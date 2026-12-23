/*
 * Copyright (c) 2026 Joe Abley
 *
 * Permission to use, copy, modify, and distribute this software for any
 * purpose with or without fee is hereby granted, provided that the above
 * copyright notice and this permission notice appear in all copies.
 *
 * THE SOFTWARE IS PROVIDED "AS IS" AND THE AUTHOR DISCLAIMS ALL WARRANTIES
 * WITH REGARD TO THIS SOFTWARE INCLUDING ALL IMPLIED WARRANTIES OF
 * MERCHANTABILITY AND FITNESS. IN NO EVENT SHALL THE AUTHOR BE LIABLE FOR
 * ANY SPECIAL, DIRECT, INDIRECT, OR CONSEQUENTIAL DAMAGES OR ANY DAMAGES
 * WHATSOEVER RESULTING FROM LOSS OF USE, DATA OR PROFITS, WHETHER IN AN
 * ACTION OF CONTRACT, NEGLIGENCE OR OTHER TORTIOUS ACTION, ARISING OUT OF
 * OR IN CONNECTION WITH THE USE OR PERFORMANCE OF THIS SOFTWARE.
 *
 * Where any part of this software is not protected by copyright, the
 * author claims no rights in it, and anyone may use, copy, modify and
 * distribute it for any purpose without restriction. The disclaimer
 * above applies to it too.
 */

/*
 * Rebuilds root zones from a BIND journal (decision 0017): the one in
 * github.com/fanf2/saveroot's journal/, of the changes from 2005072701
 * to 2014030500. A journal holds only changes, so the rebuild starts
 * from a full copy of its first serial, from another collection, and
 * applies each change in turn. Every record a change deletes must be
 * in the zone it changes, and the zone's serial must be the one the
 * change starts from; where either fails, the chain is broken, and it
 * starts again from the next serial the journal reaches that a full
 * copy is held for. No zone is written for a serial the chain starts
 * from, since it would be that full copy again, not a second one.
 *
 *   node tools/journal.ts JOURNAL BASES OUT [FIRST [LAST]]
 *
 * JOURNAL is the journal, gunzipped; BASES a checkout of
 * github.com/kjd/root-zone-history, whose archive/YYYY/root.SERIAL.zone
 * are the full copies; OUT a directory for the zones, each with its
 * sidecar, as tools/import puts them in the inbox. Only zones whose
 * serials are from FIRST to LAST are written, though every change is
 * applied. What happened, breaks included, goes to standard error.
 */

import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { gzipSync } from "node:zlib";
import { canonicalText } from "../src/canonical.ts";
import { DAY_MS, dayOf } from "../src/coverage.ts";
import { lower, type Name, nameWire, ZoneError } from "../src/name.ts";
import { canonicalRdata } from "../src/rdata.ts";
import { parseZone, type RR, soaSerial } from "../src/zone.ts";

/* The only journal format read: BIND 9's first, as this journal is. */
const MAGIC = ";BIND LOG V9\n";
const HEADER = 64;

export interface Change {
	n: number;		/* its place in the journal, from 1 */
	from: number;		/* the serial it starts from */
	to: number;		/* and the one it makes */
	deletes: RR[];
	adds: RR[];
}

/* Reads a journal's changes, in order, checking every bound. */
export function* changes(j: Uint8Array): Generator<Change> {
	const dv = new DataView(j.buffer, j.byteOffset, j.byteLength);
	const need = (at: number, len: number) => {
		if (at < 0 || at + len > j.length)
			throw new ZoneError(`the journal ends at ${j.length}, ` +
			    `before ${at + len}`);
	};
	need(0, HEADER);
	if (new TextDecoder().decode(j.subarray(0, MAGIC.length)) !== MAGIC)
		throw new ZoneError("not a BIND 9 journal of the first format");
	const begin = dv.getUint32(20), end = dv.getUint32(28);
	if (begin < HEADER || end < begin || end > j.length)
		throw new ZoneError("the journal's header is out of bounds");
	let at = begin, n = 0;
	while (at < end) {
		need(at, 12);
		const size = dv.getUint32(at), from = dv.getUint32(at + 4),
		    to = dv.getUint32(at + 8);
		const stop = at + 12 + size;
		if (stop > end)
			throw new ZoneError(`change ${n + 1} runs past the end`);
		const c: Change = { n: ++n, from, to, deletes: [], adds: [] };
		let p = at + 12, soas = 0;
		while (p < stop) {
			need(p, 4);
			const rrEnd = p + 4 + dv.getUint32(p);
			if (rrEnd > stop)
				throw new ZoneError(`a record of change ${n} runs ` +
				    "past it");
			p += 4;
			const owner: Name = [];
			let len = 0;
			for (;;) {
				need(p, 1);
				const l = j[p++];
				if (l === 0)
					break;
				if (l > 63 || (len += l + 1) > 254)
					throw new ZoneError(`a name in change ${n} is ` +
					    "too long, or compressed");
				need(p, l);
				owner.push(j.subarray(p, p + l));
				p += l;
			}
			need(p, 10);
			const type = dv.getUint16(p), klass = dv.getUint16(p + 2),
			    ttl = dv.getUint32(p + 4), rdlen = dv.getUint16(p + 8);
			if (p + 10 + rdlen !== rrEnd)
				throw new ZoneError(`a record of change ${n} is not ` +
				    "the size it says");
			const rr: RR = { owner: lower(owner), type, klass, ttl,
			    rdata: canonicalRdata(type, j.slice(p + 10, rrEnd)) };
			p = rrEnd;
			/* The old SOA begins the deletions, the new the additions. */
			if (type === 6 && owner.length === 0)
				soas++;
			if (soas === 0 || soas > 2)
				throw new ZoneError(`change ${n} is not two SOAs ` +
				    "with records after each");
			(soas === 1 ? c.deletes : c.adds).push(rr);
		}
		if (soas !== 2)
			throw new ZoneError(`change ${n} has ${soas} SOAs, not two`);
		yield c;
		at = stop;
	}
}

/* A record's identity, as an IXFR deletion names it: all but its TTL. */
function key(rr: RR): string {
	const t = new Uint8Array(4);
	new DataView(t.buffer).setUint16(0, rr.type);
	new DataView(t.buffer).setUint16(2, rr.klass);
	return Buffer.concat([nameWire(rr.owner), t, rr.rdata])
	    .toString("hex");
}

export interface Base {
	serial: number;
	text: string;		/* the master file */
	where: string;		/* what to call it in a sidecar */
}

export interface Rebuilt {
	serial: number;
	rrs: RR[];
	base: Base & { sha256: string };
	first: number;		/* the first change applied to it */
	last: number;		/* and the last */
}

/*
 * Applies the changes to full copies from base, calling out with each
 * zone rebuilt, and note with what happened. base gives the full copy
 * of a serial, or null if none is held.
 */
export function rebuild(cs: Iterable<Change>,
    base: (serial: number) => Base | null, out: (z: Rebuilt) => void,
    note: (s: string) => void = () => {}): { written: number;
    breaks: number } {
	interface Chain {
		zone: Map<string, RR>;
		base: Base & { sha256: string };
		serial: number;
		first: number;
	}
	/* A chain from the full copy of serial s, its first change n. */
	const start = (s: number, n: number): Chain | null => {
		const b = base(s);
		if (b === null)
			return null;
		const rrs = parseZone(b.text);
		if (soaSerial(rrs) !== s)
			throw new ZoneError(`the full copy of ${s} has another serial`);
		return { zone: new Map(rrs.map((rr) => [key(rr), rr])),
		    base: { ...b, sha256: createHash("sha256").update(b.text)
		    .digest("hex") }, serial: s, first: n };
	};
	let chain: Chain | null = null;
	let written = 0, breaks = 0;
	for (const c of cs) {
		if (chain === null) {
			/* Not started, or broken: wait for a serial held in full. */
			chain = start(c.from, c.n);
			if (chain === null)
				continue;
			note(`starting at ${c.from}, change ${c.n}, from ` +
			    `${chain.base.where}`);
		}
		const z = chain.zone;
		const wrong = chain.serial !== c.from ?
		    `the zone is at ${chain.serial}` : c.deletes.some((rr) =>
		    !z.has(key(rr))) ? "a record it deletes is not there" : null;
		if (wrong !== null) {
			breaks++;
			note(`broken at change ${c.n}, ${c.from} to ${c.to}: ${wrong}`);
			chain = start(c.to, c.n + 1);
			if (chain !== null)
				note(`starting again at ${c.to}, from ${chain.base.where}`);
			continue;
		}
		for (const rr of c.deletes)
			z.delete(key(rr));
		for (const rr of c.adds)
			z.set(key(rr), rr);
		chain.serial = c.to;
		out({ serial: c.to, rrs: [...z.values()], base: chain.base,
		    first: chain.first, last: c.n });
		written++;
	}
	return { written, breaks };
}

/*
 * When a serial says it was made, as tools/import dates IANA's copies:
 * NN:00 UTC on its day for YYYYMMDDNN, NN above 23 as 23, and midnight
 * for YYYYMMDD; null for a serial that is not a date.
 */
export function serialTime(s: number): number | null {
	const day = dayOf(s);
	if (day === null)
		return null;
	return day * DAY_MS + (s >= 1e9 ? Math.min(s % 100, 23) : 0) * 3600000;
}

const SAVEROOT = "github.com/fanf2/saveroot";

/* The sidecar for a rebuilt zone, as tools/import's are. */
export function sidecar(z: Rebuilt, journal: string): string {
	const changes = z.first === z.last ? `change ${z.first}` :
	    `changes ${z.first} to ${z.last}`;
	const fetchedAt = serialTime(z.serial);
	if (fetchedAt === null)
		throw new ZoneError(`${z.serial} is not a date`);
	return JSON.stringify({
		source: `rebuilt from the BIND journal in ${SAVEROOT}`,
		fetchedAt,
		provenance: `rebuilt: ${z.base.where} (SHA-256 ` +
		    `${z.base.sha256}), with ${changes} of the journal in ` +
		    `${journal} applied, dated by its serial`,
	}) + "\n";
}

if (process.argv[1]?.endsWith("tools/journal.ts")) {
	const [file, bases, outDir, lo = "0", hi = "9999999999"] =
	    process.argv.slice(2);
	if (file === undefined || bases === undefined || outDir === undefined) {
		process.stderr.write("usage: node tools/journal.ts JOURNAL " +
		    "BASES OUT [FIRST [LAST]]\n");
		process.exit(2);
	}
	const j = readFileSync(file);
	const journal = `${SAVEROOT} journal/ (SHA-256 of the whole, ` +
	    `gunzipped, ${createHash("sha256").update(j).digest("hex")})`;
	mkdirSync(outDir, { recursive: true });
	const r = rebuild(changes(j), (s) => {
		const path = `archive/${Math.floor(s / 1e6)}/root.${s}.zone`;
		return existsSync(`${bases}/${path}`) ? { serial: s,
		    text: readFileSync(`${bases}/${path}`, "utf8"),
		    where: `github.com/kjd/root-zone-history's ${path}` } : null;
	}, (z) => {
		if (z.serial < Number(lo) || z.serial > Number(hi))
			return;
		if (serialTime(z.serial) === null) {
			process.stderr.write(`journal: ${z.serial} is not a date, ` +
			    "so it is left out\n");
			return;
		}
		const name = `root.${z.serial}.journal`;
		writeFileSync(`${outDir}/${name}.zone.gz`, gzipSync(
		    canonicalText(z.rrs), { level: 9 }));
		writeFileSync(`${outDir}/${name}.json`, sidecar(z, journal));
	}, (s) => process.stderr.write(`journal: ${s}\n`));
	process.stderr.write(`journal: ${r.written} zones rebuilt, ` +
	    `${r.breaks} break${r.breaks === 1 ? "" : "s"}\n`);
}
