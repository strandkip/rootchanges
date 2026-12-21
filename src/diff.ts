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
 * What changed between two revisions of the root zone: every record
 * added or removed, for the full diff, and, for the summary, one line
 * per delegation that changed (and one for the apex) in the terms an
 * operator would use. RRSIG and NSEC change in every revision, and the
 * SOA serial too; they are counted, and kept out of the lines.
 */

import { type Name, nameText } from "./name.ts";
import { algorithmName, digestName } from "./registry.ts";
import { keyTag } from "./dnssec.ts";
import { rdataText } from "./present.ts";
import { typeText } from "./rdata.ts";
import { type RR } from "./zone.ts";
import { compareRRs } from "./zonemd.ts";
import { type Ds, type Event, Facts, type Key } from "./events.ts";
import { postQuantum, strengthOf } from "./strength.ts";
import { kskNameOf } from "./keys.ts";

const A = 1, NS = 2, SOA = 6, AAAA = 28, DS = 43, RRSIG = 46, NSEC = 47,
    DNSKEY = 48, ZONEMD = 63;

export interface Line {
	tld: string;	/* without its final dot; "." for the apex */
	text: string;	/* what changed, without the TLD */
}

export interface Diff {
	tlds: number;		/* delegations in the newer revision */
	records: number;	/* records in the newer revision */
	lines: Line[];		/* the apex first, then TLDs in canonical order */
	added: RR[];		/* in canonical order */
	removed: RR[];
	rrsig: { added: number; removed: number };
	nsec: { added: number; removed: number };
	events: Event[];	/* worth telling, in the order of lines */
}

interface RRset {
	owner: Name;
	type: number;
	ttl: number;
	rdata: Map<string, Uint8Array>;
}

const hexKey = (b: Uint8Array) => Array.from(b,
    (c) => c.toString(16).padStart(2, "0")).join("");

/* A name without its final dot, as the summaries write them. */
export function bare(n: Name): string {
	return n.length === 0 ? "." : nameText(n).slice(0, -1);
}

function index(rrs: RR[]): Map<string, RRset> {
	const m = new Map<string, RRset>();
	for (const rr of rrs) {
		const k = `${nameText(rr.owner)} ${rr.type}`;
		let s = m.get(k);
		if (s === undefined) {
			s = { owner: rr.owner, type: rr.type, ttl: rr.ttl,
			    rdata: new Map() };
			m.set(k, s);
		}
		s.rdata.set(hexKey(rr.rdata), rr.rdata);
	}
	return m;
}

/* Every record in one list and not the other, TTL included. */
function recordDiff(a: RR[], b: RR[]): RR[] {
	const key = (rr: RR) => `${nameText(rr.owner)} ${rr.type} ${rr.ttl} ` +
	    hexKey(rr.rdata);
	const inB = new Set(b.map(key));
	const seen = new Set<string>();
	const out: RR[] = [];
	for (const rr of a) {
		const k = key(rr);
		if (!inB.has(k) && !seen.has(k)) {
			seen.add(k);
			out.push(rr);
		}
	}
	return out.sort(compareRRs);
}

function dsText(rd: Uint8Array): string {
	if (rd.length < 4)
		return rdataText(DS, rd);
	return `${(rd[0] << 8) | rd[1]} ${rd[2]} ${rd[3]} ` +
	    `(${algorithmName(rd[2])}, ${digestName(rd[3])})`;
}

function keyText(rd: Uint8Array): string {
	if (rd.length < 4)
		return rdataText(DNSKEY, rd);
	const flags = (rd[0] << 8) | rd[1];
	return `${keyTag(rd)} (${flags & 1 ? "KSK" : "ZSK"}` +
	    `${flags & 0x80 ? ", revoked" : ""}, ${algorithmName(rd[3])})`;
}

/* A DNSKEY's RDATA as events.ts sees it. */
function keyOf(rd: Uint8Array): Key {
	const ksk = (((rd[0] << 8) | rd[1]) & 1) === 1, tag = keyTag(rd);
	return { tag, ksk, algorithm: algorithmName(rd[3]),
	    name: ksk ? kskNameOf(rd[3], tag) : null,
	    strength: strengthOf(rd[3], rd.subarray(4)) };
}

/* DS RDATA as events.ts sees it; too short to read, left out. */
const dsList = (m: Map<string, Uint8Array>): Ds[] => [...m.values()]
    .filter((b) => b.length >= 4).map((b) => ({ tag: (b[0] << 8) | b[1],
    algorithm: algorithmName(b[2]), number: b[2],
    postQuantum: postQuantum(b[2]) }));

const list = (m: Map<string, Uint8Array>, f: (b: Uint8Array) => string) =>
    [...m.values()].map(f).join(", ");

function minus(a: Map<string, Uint8Array>, b: Map<string, Uint8Array>):
    Map<string, Uint8Array> {
	return new Map([...a].filter(([k]) => !b.has(k)));
}

const SOA_FIELDS = ["primary", "contact", "serial", "refresh", "retry",
    "expire", "minimum"];
/* The serial changes every time, and is never a change to tell. */
const SERIAL = SOA_FIELDS.indexOf("serial");

/* The parts of one line, gathered in the order they are written. */
class Parts {
	ns: string[] = [];
	/* By host: addresses added, and removed. */
	glue = new Map<string, { added: string[]; removed: string[] }>();
	ds: string[] = [];
	other: string[] = [];
	ttl: string[] = [];
	all(): string[] {
		const glue = [...this.glue].sort(([a], [b]) => a < b ? -1 :
		    a > b ? 1 : 0).map(([host, g]) => `glue ${host}: ` +
		    [g.added.length > 0 ? `${g.added.join(" and ")} added` : "",
		    g.removed.length > 0 ? `${g.removed.join(" and ")} removed` :
		    ""].filter((x) => x !== "").join(", "));
		return [...this.ns, ...glue, ...this.ds, ...this.other,
		    ...this.ttl];
	}
}

export function diffZones(older: RR[], newer: RR[]): Diff {
	const o = index(older), n = index(newer);
	const apexNs = new Set<string>();
	for (const z of [o, n])
		for (const rd of z.get(". 2")?.rdata.values() ?? [])
			apexNs.add(rdataText(NS, rd));
	const tldName = (owner: Name) => owner.length === 0 ? "." :
	    bare([owner[owner.length - 1]]);
	const delegated = (z: Map<string, RRset>, owner: Name) =>
	    owner.length === 1 && z.has(`${nameText(owner)} ${NS}`);

	const parts = new Map<string, Parts>();
	const at = (tld: string) => {
		let p = parts.get(tld);
		if (p === undefined) {
			p = new Parts();
			parts.set(tld, p);
		}
		return p;
	};
	const born = new Set<string>(), gone = new Set<string>();
	const facts = new Facts();
	const empty = new Map<string, Uint8Array>();
	const keys = new Set([...o.keys(), ...n.keys()]);
	for (const k of keys) {
		const was = o.get(k), now = n.get(k);
		const s = (now ?? was) as RRset;
		if (s.type === RRSIG || s.type === NSEC)
			continue;
		const before = was?.rdata ?? empty, after = now?.rdata ?? empty;
		const added = minus(after, before), removed = minus(before, after);
		const owner = bare(s.owner);
		const ownerText = nameText(s.owner);
		/* Glue for the root's own servers belongs to the apex. */
		const tld = (s.type === A || s.type === AAAA) &&
		    apexNs.has(ownerText) ? "." : tldName(s.owner);
		if (s.owner.length === 1 && s.type === NS) {
			if (was === undefined)
				born.add(tld);
			else if (now === undefined)
				gone.add(tld);
		}
		if (was !== undefined && now !== undefined && was.ttl !== now.ttl)
			at(tld).ttl.push(`${owner === tld ? "" : owner + " "}` +
			    `${typeText(s.type)} TTL ${was.ttl} to ${now.ttl}`);
		if (added.size === 0 && removed.size === 0)
			continue;
		const p = at(tld);
		const what = (verb: string, m: Map<string, Uint8Array>,
		    f: (b: Uint8Array) => string) => m.size === 0 ? [] :
		    [`${verb} ${list(m, f)}`];
		switch (s.type) {
		case NS:
			if (s.owner.length <= 1) {
				const host = (b: Uint8Array) =>
				    rdataText(NS, b).replace(/\.$/, "") || ".";
				p.ns.push(...[...added.values()].map((b) =>
				    `NS ${host(b)} added`),
				    ...[...removed.values()].map((b) =>
				    `NS ${host(b)} removed`));
				const a = [...added.values()].map(host),
				    r = [...removed.values()].map(host);
				if (s.owner.length === 0) {
					facts.rootNs.added.push(...a);
					facts.rootNs.removed.push(...r);
				} else if (was !== undefined && now !== undefined)
					facts.nsChange(tld, a, r);
				continue;
			}
			break;
		case A:
		case AAAA: {
			const addr = (b: Uint8Array) => rdataText(s.type, b);
			let g = p.glue.get(owner);
			if (g === undefined) {
				g = { added: [], removed: [] };
				p.glue.set(owner, g);
			}
			g.added.push(...[...added.values()].map(addr));
			g.removed.push(...[...removed.values()].map(addr));
			facts.glueChange(tld, owner, [...added.values()].map(addr),
			    [...removed.values()].map(addr));
			continue;
		}
		case DS:
			if (s.owner.length === 1) {
				const signed = after.size > 0 && before.size === 0;
				const unsigned = before.size > 0 && after.size === 0;
				p.ds.push(...what("DS added:", added, dsText)
				    .map((t) => signed ? `${t}, now signed` : t),
				    ...what("DS removed:", removed, dsText)
				    .map((t) => unsigned ? `${t}, now unsigned` : t));
				const algs = (m: Map<string, Uint8Array>) => [...new Set(
				    [...m.values()].map((b) => b[2]))].sort((x, y) => x - y)
				    .map(algorithmName).join(" and ");
				if (!signed && !unsigned && algs(before) !== algs(after))
					p.ds.push(`DS algorithms now ${algs(after)}, ` +
					    `were ${algs(before)}`);
				facts.ds.set(tld, { before: dsList(before),
				    after: dsList(after) });
				continue;
			}
			break;
		case DNSKEY:
			if (s.owner.length === 0) {
				p.other.push(...dnskeyParts(added, removed, facts));
				continue;
			}
			break;
		case SOA:
			if (s.owner.length === 0 && before.size === 1 &&
			    after.size === 1) {
				const f = (m: Map<string, Uint8Array>) =>
				    rdataText(SOA, [...m.values()][0]).split(" ");
				const a = f(before), b = f(after);
				for (let i = 0; i < SOA_FIELDS.length; i++)
					if (i !== SERIAL && a[i] !== b[i]) {
						p.other.push(`SOA ${SOA_FIELDS[i]} ${a[i]} ` +
						    `to ${b[i]}`);
						facts.soa.push({ field: SOA_FIELDS[i], from: a[i],
						    to: b[i] });
					}
				continue;
			}
			break;
		case ZONEMD:
			if (s.owner.length === 0) {
				const params = (m: Map<string, Uint8Array>) => new Set(
				    [...m.values()].map((b) => b.length >= 6 ?
				    `scheme ${b[4]} hash ${b[5]}` : "malformed"));
				const pa = params(before), pb = params(after);
				for (const x of pb)
					if (!pa.has(x)) {
						p.other.push(`ZONEMD ${x} added`);
						facts.zonemd.added.push(x);
					}
				for (const x of pa)
					if (!pb.has(x)) {
						p.other.push(`ZONEMD ${x} removed`);
						facts.zonemd.removed.push(x);
					}
				continue;
			}
			break;
		}
		const label = typeText(s.type) +
		    (s.owner.length > 1 ? ` at ${owner}` : "");
		const rd = (b: Uint8Array) => rdataText(s.type, b);
		p.other.push(...what(`${label} added:`, added, rd),
		    ...what(`${label} removed:`, removed, rd));
	}

	const lines: Line[] = [];
	const order = [...parts.keys()].sort((x, y) => x === "." ? -1 :
	    y === "." ? 1 : x < y ? -1 : x > y ? 1 : 0);
	for (const tld of order) {
		let text: string;
		if (born.has(tld)) {
			const ns = n.get(`${tld}. ${NS}`)?.rdata ?? empty;
			const ds = n.get(`${tld}. ${DS}`)?.rdata ?? empty;
			facts.born.set(tld, { ns: [...ns.values()].map((b) =>
			    rdataText(NS, b)), ds: dsList(ds) });
			text = `TLD added: NS ${list(ns, (b) =>
			    rdataText(NS, b).replace(/\.$/, ""))}` +
			    (ds.size > 0 ? `; DS ${list(ds, dsText)}` : "; unsigned");
		} else if (gone.has(tld)) {
			text = "TLD removed";
			facts.gone.add(tld);
		}
		else {
			const all = parts.get(tld)?.all() ?? [];
			if (all.length === 0)
				continue;
			text = all.join("; ");
		}
		/* A sentence ends with one dot, even after a name's own. */
		lines.push({ tld, text: text.endsWith(".") ? text : text + "." });
	}

	const added = recordDiff(newer, older), removed = recordDiff(older, newer);
	const count = (l: RR[], t: number) => l.filter((r) => r.type === t)
	    .length;
	let tlds = 0;
	for (const s of n.values())
		if (s.type === NS && delegated(n, s.owner))
			tlds++;
	return {
		tlds, records: newer.length, lines, added, removed,
		rrsig: { added: count(added, RRSIG), removed: count(removed, RRSIG) },
		nsec: { added: count(added, NSEC), removed: count(removed, NSEC) },
		events: facts.events(lines.map((l) => l.tld)),
	};
}

/*
 * The root's keys. A key revoked (RFC 5011) comes back with the REVOKE
 * bit set and so a new key tag: that is said as a revocation, not as a
 * key removed and another added.
 */
function dnskeyParts(added: Map<string, Uint8Array>,
    removed: Map<string, Uint8Array>, facts: Facts): string[] {
	const out: string[] = [];
	const add = new Map(added), rem = new Map(removed);
	for (const [k, b] of added) {
		if (b.length < 2 || !(b[1] & 0x80))
			continue;
		const was = b.slice();
		was[1] &= ~0x80;
		const wk = hexKey(was);
		if (rem.has(wk)) {
			out.push(`DNSKEY ${keyTag(was)} revoked, now tag ${keyTag(b)}`);
			facts.keys.revoked.push(keyOf(was));
			add.delete(k);
			rem.delete(wk);
		}
	}
	if (add.size > 0)
		out.push(`DNSKEY added: ${list(add, keyText)}`);
	if (rem.size > 0)
		out.push(`DNSKEY removed: ${list(rem, keyText)}`);
	facts.keys.added.push(...[...add.values()].filter((b) => b.length >= 4)
	    .map(keyOf));
	facts.keys.removed.push(...[...rem.values()].filter((b) => b.length >= 4)
	    .map(keyOf));
	return out;
}

/* Every record added or removed, as a text file. */
export function fullDiff(older: number, newer: number, d: Diff,
    text: (rr: RR) => string): string {
	const tagged = [...d.removed.map((rr) => ({ rr, s: "-" })),
	    ...d.added.map((rr) => ({ rr, s: "+" }))]
	    .sort((a, b) => compareRRs(a.rr, b.rr) ||
	    (a.s === b.s ? 0 : a.s === "-" ? -1 : 1));
	return `; The root zone from ${older} to ${newer}: ` +
	    `${d.removed.length} records removed, ${d.added.length} added.\n` +
	    "; Lines with - were in the first, + in the second.\n" +
	    tagged.map((t) => t.s + text(t.rr)).join("\n") +
	    (tagged.length > 0 ? "\n" : "");
}
