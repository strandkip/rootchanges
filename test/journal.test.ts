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


/* tools/journal.ts: rebuilding zones from a BIND journal. */

import assert from "node:assert/strict";
import { test } from "node:test";
import { changes, rebuild, type Rebuilt, serialTime, sidecar }
    from "../tools/journal.ts";
import { parseSidecar } from "../src/inbox.ts";
import { canonicalText } from "../src/canonical.ts";
import { parseZone, rrWire, type RR } from "../src/zone.ts";
import { journal } from "./helpers.ts";
import { ZoneError } from "../src/name.ts";

const zone = (serial: number, ...more: string[]) => [
	`. 86400 IN SOA a.root-servers.net. nstld.verisign-grs.com. ` +
	    `${serial} 1800 900 604800 86400`,
	". 518400 IN NS a.root-servers.net.",
	"a.root-servers.net. 3600000 IN A 198.41.0.4",
	...more].join("\n") + "\n";
const rrs = (text: string) => parseZone(text);
const soa = (serial: number) => rrs(zone(serial))[0];

const rr = (line: string) => rrs(zone(1) + line + "\n").pop()!;
const B = rr("b. 172800 IN NS ns.b.");
const C = rr("c. 172800 IN NS ns.c.");
const D = rr("d. 172800 IN NS ns.d.");

test("A journal's changes, deletions and additions apart", () => {
	const j = journal([[2005072701, 2005072800, [], [B]],
	    [2005072800, 2005072801, [B], [C, D]]]);
	const cs = [...changes(j)];
	assert.deepEqual(cs.map((c) => [c.n, c.from, c.to, c.deletes.length,
	    c.adds.length]), [[1, 2005072701, 2005072800, 1, 2],
	    [2, 2005072800, 2005072801, 2, 3]]);
	/* Each side starts with its SOA; names come lowercased. */
	assert.equal(cs[1].deletes[1].type, 2);
});

test("A journal that is not one, or is cut short, is refused", () => {
	const j = journal([[1, 2, [], [B]]]);
	const not = j.slice();
	not[10] = 0x30;
	assert.throws(() => [...changes(not)], /not a BIND 9 journal/);
	assert.throws(() => [...changes(j.slice(0, 40))], ZoneError);
	/* The header says the changes run further than the file. */
	assert.throws(() => [...changes(j.slice(0, j.length - 3))], ZoneError);
	/* A record's length that runs past its change. */
	const long = j.slice();
	new DataView(long.buffer).setUint32(64 + 12, 9999);
	assert.throws(() => [...changes(long)], /runs past/);
	/* A change with one SOA only. */
	const one = journal([[1, 2, [], []]]);
	const cut = one.slice(0, 64 + 12 + 4 + rrWire(soa(1)).length);
	new DataView(cut.buffer).setUint32(64, 4 + rrWire(soa(1)).length);
	new DataView(cut.buffer).setUint32(28, cut.length);
	assert.throws(() => [...changes(cut)], /1 SOAs, not two/);
	/* Names with a label over 63 octets, or over 255 in all. */
	const raw = (labels: number[]) => new Uint8Array([...labels.flatMap(
	    (l) => [l, ...new Array(l).fill(0x61)]), 0, 0, 99, 0, 1, 0, 0, 0, 0,
	    0, 0]);
	assert.doesNotThrow(() => [...changes(journal([[1, 2, [raw([63])],
	    []]]))]);
	assert.throws(() => [...changes(journal([[1, 2, [raw([64])], []]]))],
	    ZoneError);
	assert.throws(() => [...changes(journal([[1, 2, [raw([63, 63, 63,
	    63])], []]]))], ZoneError);
});

/* Rebuilds from bases, returning what was written and noted. */
function run(cs: [number, number, RR[], RR[]][],
    bases: { [serial: number]: string }) {
	const out: Rebuilt[] = [], notes: string[] = [];
	const r = rebuild(changes(journal(cs)), (s) => bases[s] === undefined ?
	    null : { serial: s, text: bases[s], where: `base ${s}` },
	    (z) => out.push(z), (s) => notes.push(s));
	return { r, out, notes };
}

test("Each change makes the next zone, from a full copy of the first", () => {
	const { r, out, notes } = run([[2005072701, 2005072800, [], [B]],
	    [2005072800, 2005072801, [B], [C]]], { 2005072701: zone(2005072701) });
	assert.deepEqual(r, { written: 2, breaks: 0 });
	assert.deepEqual(out.map((z) => z.serial), [2005072800, 2005072801]);
	assert.equal(canonicalText(out[1].rrs),
	    canonicalText(rrs(zone(2005072801, "c. 172800 IN NS ns.c."))));
	assert.equal(canonicalText(out[0].rrs),
	    canonicalText(rrs(zone(2005072800, "b. 172800 IN NS ns.b."))));
	assert.deepEqual([out[1].first, out[1].last], [1, 2]);
	assert.match(notes[0], /starting at 2005072701, change 1, from base/);
});

test("Nothing is written until a full copy is held", () => {
	const { r, out } = run([[1, 2, [], [B]], [2, 3, [], [C]],
	    [3, 4, [], [D]]], { 2: zone(2) });
	assert.deepEqual(r, { written: 2, breaks: 0 });
	assert.deepEqual(out.map((z) => [z.serial, z.first, z.last]),
	    [[3, 2, 2], [4, 2, 3]]);
});

test("A deletion of a record not there breaks the chain", () => {
	/*
	 * Change 2 deletes C, never added: broken. 3 is held in full, so
	 * the chain starts again there, and 3 itself is not written.
	 */
	const { r, out, notes } = run([[1, 2, [], [B]], [2, 3, [C], [D]],
	    [3, 4, [D], []]], { 1: zone(1), 3: zone(3, "d. 172800 IN NS ns.d.") });
	assert.deepEqual(r, { written: 2, breaks: 1 });
	assert.deepEqual(out.map((z) => [z.serial, z.first, z.base.serial]),
	    [[2, 1, 1], [4, 3, 3]]);
	assert.equal(canonicalText(out[1].rrs), canonicalText(rrs(zone(4))));
	assert.match(notes.join("\n"), /broken at change 2, 2 to 3: a record it deletes is not there\nstarting again at 3, from base 3/);
	/* A TTL is no part of what a deletion names. */
	const ttl = rr("b. 86400 IN NS ns.b.");
	assert.equal(run([[1, 2, [], [B]], [2, 3, [ttl], []]], { 1: zone(1) })
	    .r.breaks, 0);
});

test("A change from another serial than the zone's breaks the chain", () => {
	const { r, out, notes } = run([[1, 2, [], [B]], [5, 6, [], [C]],
	    [6, 7, [], [D]]], { 1: zone(1) });
	assert.deepEqual(r, { written: 1, breaks: 1 });
	assert.deepEqual(out.map((z) => z.serial), [2]);
	assert.match(notes.join("\n"), /broken at change 2, 5 to 6: the zone is at 2/);
});

test("A rebuilt zone's sidecar names its base and changes", () => {
	const { out } = run([[2005072701, 2005072800, [], [B]],
	    [2005072800, 2005072801, [B], [C]]], { 2005072701: zone(2005072701) });
	const side = parseSidecar(new TextEncoder().encode(sidecar(out[1],
	    "the journal")));
	assert.equal(side.source,
	    "rebuilt from the BIND journal in github.com/fanf2/saveroot");
	assert.equal(side.fetchedAt, Date.UTC(2005, 6, 28, 1));
	assert.match(side.provenance, /^rebuilt: base 2005072701 \(SHA-256 [0-9a-f]{64}\), with changes 1 to 2 of the journal in the journal applied, dated by its serial$/);
	assert.match(sidecar(out[0], "j"), /with change 1 of/);
	assert.equal(side.dataSource, undefined, "the server is not known");
	assert.equal(serialTime(2005072799), Date.UTC(2005, 6, 27, 23));
	assert.equal(serialTime(19940810), Date.UTC(1994, 7, 10),
	    "YYYYMMDD at midnight");
	assert.equal(serialTime(2005023100), null, "not a day");
	assert.equal(serialTime(42), null);
	assert.throws(() => sidecar({ ...out[0], serial: 2005023100 }, "j"),
	    /2005023100 is not a date/, "never dated 1970");
});
