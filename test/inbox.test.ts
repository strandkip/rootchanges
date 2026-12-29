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

/* Filing zones from other people's archives, through the inbox. */

import assert from "node:assert/strict";
import { test } from "node:test";
import { defaultDataSource, fileInbox, inboxName, parseSidecar } from
    "../src/inbox.ts";
import { pollDue } from "../src/poll.ts";
import { ZoneError } from "../src/name.ts";
import { CloudStore, gzip } from "../src/store.ts";
import { baseZone, database, enc, fullySigned, makeKeys, MemoryBucket,
    NOW } from "./helpers.ts";

const side = (n = 0) => JSON.stringify({ source: "a file", fetchedAt: n,
    provenance: "owner/repo, archive/2015/root.2015010100.zone" });

async function setup(t: any) {
	let d;
	try {
		d = await database();
	} catch {
		t.skip("node:sqlite needs Node.js 22.13 or later");
		return null;
	}
	const bucket = new MemoryBucket();
	const store = new CloudStore(d.d1, bucket as any);
	const keys = await makeKeys();
	const add = async (origin: string, name: string, zone: string,
	    sidecar = side()) => {
		await bucket.put(`inbox/${origin}/${name}.zone.gz`,
		    await gzip(enc(zone)));
		await bucket.put(`inbox/${origin}/${name}.json`, sidecar);
	};
	const rows = () => d.db.prepare("SELECT serial, origin, checks, " +
	    "quarantined, content IS NOT NULL AND content != '' AS has, source, " +
	    "fetched_at FROM revisions ORDER BY serial, fetched_at, sha256")
	    .all().map((r: any) => ({ ...r }));
	const problems = () => d.db.prepare("SELECT text FROM problems ORDER " +
	    "BY id").all().map((r: any) => r.text);
	return { d, bucket, store, keys, add, rows, problems };
}

test("Archived zones are filed, checked as well as they can be", async (t) => {
	const s = await setup(t);
	if (s === null)
		return;
	/* saveroot stands for a source not yet usable. */
	s.d.db.prepare("UPDATE sources SET usable = 0 WHERE name = 'saveroot'")
	    .run();
	const signed = await fullySigned(2015010100, s.keys);
	await s.add("saveroot", "a", signed, side(5));
	/* The same records again, in another order: dropped. */
	await s.add("saveroot", "b", signed.split("\n").reverse().join("\n"));
	/* From before the root was signed: filed, unchecked. */
	await s.add("saveroot", "c", baseZone(2009010100));
	/* Signed, but a signature fails: quarantined. */
	await s.add("saveroot", "d", (await fullySigned(2015010200, s.keys))
	    .replace("0123456789abcdef0123", "f123456789abcdef0123"));
	assert.equal(await fileInbox(s.store, NOW, { anchors: s.keys.anchors }), 4);
	assert.deepEqual(s.rows(), [
		{ serial: 2009010100, origin: "saveroot", checks: 0, quarantined: 0,
		    has: 1, source: "a file", fetched_at: 0 },
		{ serial: 2015010100, origin: "saveroot", checks: 1, quarantined: 0,
		    has: 1, source: "a file", fetched_at: 5 },
		{ serial: 2015010200, origin: "saveroot", checks: 0, quarantined: 1,
		    has: 1, source: "a file", fetched_at: 0 },
	]);
	assert.deepEqual(s.problems(), []);
	assert.deepEqual(s.d.db.prepare("SELECT serial, confidence FROM " +
	    "revisions ORDER BY serial").all().map((r: any) =>
	    `${r.serial} ${r.confidence}`), ["2009010100 1",
	    "2015010100 3", "2015010200 1"],
	    "every signature in one copy, no ZONEMD, is 3; nothing checked, 1");
	assert.deepEqual([...s.bucket.objects.keys()].filter((k) =>
	    k.startsWith("inbox/")), [], "the inbox is emptied");
	const filed = [...s.bucket.objects.keys()].filter((k) =>
	    !k.startsWith("canonical/")).sort();
	assert.match(filed[0], /^quarantine\/2015010200-[0-9a-f]{64}\.zone\.gz$/);
	assert.deepEqual(filed.slice(1), ["zones/2009/2009010100.zone.gz",
	    "zones/2015/2015010100.zone.gz"]);
	assert.equal(s.bucket.objects.get("zones/2015/2015010100.zone.gz")!
	    .customMetadata!.origin, "saveroot");
	/* Held: not shown until the source is allowed. */
	assert.deepEqual((await s.store.revisions(10)).map((r) => r.serial), []);
	assert.equal(await s.store.latest(), null,
	    "signatures alone do not say what the newest is");
});

test("Copies with the same records are kept once for each data source",
    async (t) => {
	const s = await setup(t);
	if (s === null)
		return;
	const z = baseZone(2009010100);
	const from = (ds: string, n: number) => JSON.stringify({ source: "s",
	    fetchedAt: n, provenance: "p", dataSource: ds });
	await s.add("tldr", "a", z, from("b.root-servers.net", 1));
	await s.add("tldr", "b", z, from("k.root-servers.net", 2));
	await s.add("tldr", "c", z.split("\n").reverse().join("\n"),
	    from("k.root-servers.net", 3));
	await s.add("tldr", "d", z + "; a comment\n", side(4));
	await s.add("tldr", "e", z + "; another\n", side(5));
	assert.equal(await fileInbox(s.store, NOW, { anchors: s.keys.anchors }), 5);
	assert.deepEqual(s.d.db.prepare("SELECT data_source AS ds FROM " +
	    "revisions ORDER BY ds").all().map((r: any) => r.ds),
	    ["b.root-servers.net", "k.root-servers.net", "unknown"]);
	assert.deepEqual(s.problems(), []);
});

test("What the inbox cannot file is refused and removed", async (t) => {
	const s = await setup(t);
	if (s === null)
		return;
	await s.add("nobody", "a", baseZone(2009010100));
	await s.add("saveroot", "b", baseZone(2009010100), "{}");
	await s.add("saveroot", "c", "no zone here\n");
	await s.add("saveroot", "d", ".\t1\tIN\tNS\ta.root-servers.net.\n");
	await s.bucket.put("inbox/saveroot/e.json", side());
	assert.equal(await fileInbox(s.store, NOW, { anchors: s.keys.anchors }), 5);
	assert.deepEqual(s.rows(), []);
	const p = s.problems();
	assert.equal(p.length, 5);
	assert.match(p[0], /^refused inbox\/nobody\/a\.json: nobody is not a source$/);
	assert.match(p[1], /b\.json: the sidecar should hold source/);
	assert.match(p[2], /c\.json: line 1/);
	assert.match(p[3], /d\.json: it has no SOA$/);
	assert.match(p[4], /e\.json: inbox\/saveroot\/e\.zone\.gz is missing/);
	assert.deepEqual([...s.bucket.objects.keys()], []);
});

test("A serial in the future is refused", async (t) => {
	const s = await setup(t);
	if (s === null)
		return;
	/* NOW is 19 December 2026. */
	await s.add("saveroot", "a", await fullySigned(2099010100, s.keys));
	await s.add("saveroot", "b", await fullySigned(4000000000, s.keys));
	await s.add("saveroot", "c", await fullySigned(2026122200, s.keys));
	await s.add("saveroot", "d", await fullySigned(2026122199, s.keys));
	assert.equal(await fileInbox(s.store, NOW, { anchors: s.keys.anchors }), 4);
	assert.deepEqual(s.rows().map((r: any) => r.serial), [2026122199]);
	assert.deepEqual(s.problems().map((p: string) => p.replace(/^.*: /, "")),
	    [2099010100, 4000000000, 2026122200].map((n) =>
	    `its serial, ${n}, is in the future`));
});

test("A zone with no DNSKEY is quarantined once the root was signed",
    async (t) => {
	const s = await setup(t);
	if (s === null)
		return;
	await s.add("saveroot", "a", baseZone(2010071500));
	await s.add("saveroot", "b", baseZone(2010071600));
	assert.equal(await fileInbox(s.store, NOW, { anchors: s.keys.anchors }), 2);
	assert.deepEqual(s.rows().map((r: any) => [r.serial, r.quarantined]),
	    [[2010071500, 0], [2010071600, 1]]);
	assert.equal(await s.store.latest(), null,
	    "neither says what the newest is");
});

test("A zone filed between two worked out has the later worked out again",
    async (t) => {
	const s = await setup(t);
	if (s === null)
		return;
	s.d.db.prepare("UPDATE sources SET usable = 1 WHERE name = 'saveroot'")
	    .run();
	const add = s.d.db.prepare("INSERT INTO revisions (serial, sha256, " +
	    "kind, source, fetched_at, size, verified, detail, zonemd, anchor, " +
	    "provenance, object, quarantined, checks) VALUES (?, ?, 'zone', " +
	    "'s', 1, 1, 1, '', NULL, NULL, 'p', 'o', 0, 2)");
	const done = s.d.db.prepare("INSERT INTO changes (serial, previous, " +
	    "fetched_at, computed_at, tlds, changed, apex, added, removed, " +
	    "rrsig_added, rrsig_removed, nsec_added, nsec_removed, summary, " +
	    "error, events, compliance) VALUES (?, ?, 0, 0, 0, 0, 0, 0, 0, 0, " +
	    "0, 0, 0, '', NULL, 0, 0)");
	add.run(2009010100, "a");
	add.run(2009030100, "b");
	add.run(2009040100, "c");
	done.run(2009010100, null);
	done.run(2009030100, 2009010100);
	done.run(2009040100, 2009030100);
	for (const n of [2009010100, 2009030100, 2009040100])
		s.d.db.prepare("INSERT INTO stats (serial, tlds, cc, generic, " +
		    "special, test, idn, signed, algorithms, digests, keys) VALUES " +
		    "(?, 0, 0, 0, 0, 0, 0, 0, '{}', '{}', '[]')").run(n);
	assert.deepEqual(await s.store.pending(10), []);
	await s.add("saveroot", "x", baseZone(2009020100));
	assert.equal(await fileInbox(s.store, NOW, { anchors: s.keys.anchors }), 1);
	assert.deepEqual((await s.store.pending(10)).map((k) => k.serial),
	    [2009030100, 2009020100], "newest first");
	assert.equal(s.d.db.prepare("SELECT count(*) AS n FROM stats WHERE " +
	    "serial = 2009030100").get().n, 1,
	    "a revision's own numbers do not depend on the one before");
});

test("Sidecars and inbox names are held to their form", () => {
	assert.deepEqual(parseSidecar(enc(side(7))), { source: "a file",
	    fetchedAt: 7, provenance: "owner/repo, archive/2015/root.2015010100.zone" });
	for (const bad of ["[]", "null", "{", side(-1),
	    JSON.stringify({ source: "", fetchedAt: 0, provenance: "p" }),
	    JSON.stringify({ source: "s", fetchedAt: 0.5, provenance: "p" }),
	    JSON.stringify({ source: "s", fetchedAt: 0, provenance: "p", x: 1 }),
	    JSON.stringify({ source: "s", fetchedAt: 0, provenance: "p",
	    dataSource: "" }),
	    JSON.stringify({ source: "s", fetchedAt: 0, provenance: "p",
	    dataSource: "a b" }),
	    JSON.stringify({ source: "s", fetchedAt: 0, provenance: "p",
	    dataSource: 1 })])
		assert.throws(() => parseSidecar(enc(bad)), ZoneError, bad);
	assert.throws(() => parseSidecar(Uint8Array.of(0xff)), ZoneError);
	assert.deepEqual(parseSidecar(enc(JSON.stringify({ source: "s",
	    fetchedAt: 1, provenance: "p", dataSource: "k.root-servers.net" }))),
	    { source: "s", fetchedAt: 1, provenance: "p",
	    dataSource: "k.root-servers.net" });
	assert.deepEqual([[2011072023, "root-zone-history"], [2011072100,
	    "root-zone-history"], [2015010100, "saveroot"]].map(([n, o]) =>
	    defaultDataSource(o as string, n as number)),
	    ["unknown", "IANA", "unknown"], "IANA's own from RZM's first day");
	assert.deepEqual(inboxName("inbox/saveroot/root.2015010100.json"),
	    { origin: "saveroot", name: "root.2015010100" });
	for (const bad of ["inbox/Saveroot/a.json", "inbox/a/b/c.json",
	    "inbox/a/b.zone.gz", "zones/a/b.json", "inbox/-a/b.json"])
		assert.equal(inboxName(bad), null, bad);
});

test("Every fifteenth minute polls", () => {
	const m = (n: number) => Date.UTC(2026, 11, 19, 12, n, 0, 7);
	assert.deepEqual([0, 1, 14, 15, 30, 44, 45].map((n) => pollDue(m(n))),
	    [true, false, false, true, true, false, true]);
});

test("The inbox reads no more than it is allowed", async (t) => {
	const s = await setup(t);
	if (s === null)
		return;
	await s.bucket.put("inbox/x/a.zone.gz", await gzip(new Uint8Array(1000)));
	await s.bucket.put("inbox/x/a.json", "x".repeat(10));
	assert.equal((await s.store.inboxRead("inbox/x/a.zone.gz", 1000))
	    ?.length, 1000);
	assert.equal(await s.store.inboxRead("inbox/x/a.zone.gz", 999), null);
	assert.equal((await s.store.inboxRead("inbox/x/a.json", 10))?.length, 10);
	assert.equal(await s.store.inboxRead("inbox/x/a.json", 9), null);
	assert.equal(await s.store.inboxRead("inbox/x/b.json", 9), null);
});

test("The inbox takes from each collection in turn", async (t) => {
	const s = await setup(t);
	if (s === null)
		return;
	for (const n of ["a", "b", "c"])
		await s.bucket.put(`inbox/root-zone-history/${n}.json`, side());
	await s.bucket.put("inbox/tldr/x.json", side());
	await s.bucket.put("inbox/tldr/x.zone.gz", "z");
	await s.bucket.put("inbox/tldr-2/y.json", side());
	assert.deepEqual(await s.store.inbox(4), [
		"inbox/root-zone-history/a.json", "inbox/tldr-2/y.json",
		"inbox/tldr/x.json", "inbox/root-zone-history/b.json"]);
	assert.deepEqual(await s.store.inbox(10), [
		"inbox/root-zone-history/a.json", "inbox/tldr-2/y.json",
		"inbox/tldr/x.json", "inbox/root-zone-history/b.json",
		"inbox/root-zone-history/c.json"]);
});

test("The test bucket pages a delimited list as R2 does", async () => {
	const b = new MemoryBucket();
	for (const k of ["p/a/1", "p/a/2", "p/b", "p/c/1", "p/d"])
		await b.put(k, "x");
	const l = await b.list({ prefix: "p/", delimiter: "/", limit: 3 });
	assert.deepEqual(l.delimitedPrefixes, ["p/a/", "p/c/"]);
	assert.deepEqual(l.objects.map((o) => o.key), ["p/b"]);
});

test("Filing stops taking zones when time runs out, partway", async (t) => {
	const s = await setup(t);
	if (s === null)
		return;
	for (const n of ["a", "b", "c"])
		await s.add("saveroot", n, baseZone(2009010100 + "abc".indexOf(n)));
	/* The clock passes the limit as the first zone is put away. */
	const until = Date.now() + 60_000;
	const remove = s.store.inboxRemove.bind(s.store);
	const now = Date.now;
	s.store.inboxRemove = async (k: string[]) => {
		Date.now = () => until;
		return remove(k);
	};
	try {
		assert.equal(await fileInbox(s.store, NOW,
		    { limit: 2, anchors: s.keys.anchors, until }), 1);
	} finally {
		Date.now = now;
	}
	assert.equal(s.rows().length, 1);
	/* The rest are filed by the next run. */
	assert.equal(await fileInbox(s.store, NOW,
	    { anchors: s.keys.anchors }), 2);
	assert.equal(s.rows().length, 3);
});

test("A zone that ends the run each time is refused, and the rest filed",
    async (t) => {
	const s = await setup(t);
	if (s === null)
		return;
	await s.add("saveroot", "a", baseZone(2009010100));
	await s.add("saveroot", "b", baseZone(2009010200));
	/* Begun by three runs that never came back. */
	for (let i = 1; i <= 3; i++)
		assert.equal(await s.store.begin("inbox/saveroot/a.json"), i);
	await fileInbox(s.store, NOW);
	assert.deepEqual(s.rows().map((r: any) => r.serial), [2009010200]);
	assert.deepEqual(s.problems(), ["refused inbox/saveroot/a.json: 3 " +
	    "runs began it and did not finish"]);
	assert.deepEqual([...s.bucket.objects.keys()].filter((k) =>
	    k.startsWith("inbox/")), []);
	assert.equal(s.d.db.prepare("SELECT count(*) AS n FROM tries").get().n,
	    0, "nothing is left counted");
});

test("The store failing is not counted against a zone", async (t) => {
	const s = await setup(t);
	if (s === null)
		return;
	await s.add("saveroot", "a", baseZone(2009010100));
	const real = s.store.save;
	s.store.save = async () => { throw new Error("D1 is away"); };
	for (let i = 0; i < 5; i++)
		await fileInbox(s.store, NOW);
	assert.equal(s.problems().length, 5);
	s.store.save = real;
	await fileInbox(s.store, NOW);
	assert.deepEqual(s.rows().map((r: any) => r.serial), [2009010100]);
});
