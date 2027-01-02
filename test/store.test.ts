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

/* The store, against D1's schema. */

import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { test } from "node:test";
import { CloudStore, gunzip, gzip, recordsFile } from "../src/store.ts";
import { database, MemoryBucket } from "./helpers.ts";
import { notable } from "../src/page.ts";
import { keepPageRows, pageRows } from "../src/pagerows.ts";


test("held counts the distinct unquarantined serials of each day",
    async (t) => {
	let d;
	try {
		d = await database();
	} catch {
		t.skip("node:sqlite needs Node.js 22.13 or later");
		return;
	}
	const add = d.db.prepare("INSERT INTO revisions (serial, sha256, " +
	    "kind, source, fetched_at, size, verified, detail, zonemd, anchor, " +
	    "provenance, object, quarantined) VALUES (?, ?, 'zone', 's', 0, 1, " +
	    "1, '', NULL, NULL, 'p', 'o', ?)");
	add.run(2026121900, "a", 0);
	add.run(2026121900, "b", 0);	/* the same serial, twice */
	add.run(2026121901, "c", 0);
	add.run(2026121902, "d", 1);	/* quarantined */
	add.run(2026122003, "e", 1);	/* quarantined, alone on its day */
	add.run(2026122100, "f", 0);
	add.run(19930311, "g", 0);	/* YYYYMMDD, as in 1993 */
	add.run(1993031, "h", 0);	/* seven digits: no date */
	const store = new CloudStore(d.d1, {} as any);
	assert.deepEqual((await store.held()).map((h) => ({ ...h })), [
		{ date: null, n: 1, sources: 1, best: 1, low: 1 },
		{ date: 19930311, n: 1, sources: 1, best: 1, low: 1 },
		{ date: 20261219, n: 2, sources: 1, best: 1, low: 1 },
		{ date: 20261221, n: 1, sources: 1, best: 1, low: 1 },
	]);
});

test("Revisions worked out before there were numbers are done again",
    async (t) => {
	let d;
	try {
		d = await database();
	} catch {
		t.skip("node:sqlite needs Node.js 22.13 or later");
		return;
	}
	const add = d.db.prepare("INSERT INTO revisions (serial, sha256, " +
	    "kind, source, fetched_at, size, verified, detail, zonemd, anchor, " +
	    "provenance, object, quarantined) VALUES (?, ?, 'zone', 's', ?, 1, " +
	    "1, '', NULL, NULL, 'p', 'o', 0)");
	const done = d.db.prepare("INSERT INTO changes (serial, previous, " +
	    "fetched_at, computed_at, tlds, changed, apex, added, removed, " +
	    "rrsig_added, rrsig_removed, nsec_added, nsec_removed, summary, " +
	    "error, events, compliance) VALUES (?, NULL, 0, 0, 0, 0, 0, 0, 0, " +
	    "0, 0, 0, 0, '', ?, ?, 0)");
	add.run(2026121900, "a", 1);
	add.run(2026121901, "b", 2);
	add.run(2026121902, "c", 3);
	add.run(2026121903, "d", 4);
	add.run(2026121904, "e", 5);
	add.run(2026121905, "f", 6);
	add.run(2026121906, "g", 7);
	done.run(2026121900, null, 0);	/* before the stats table */
	done.run(2026121901, "broken", null);	/* could not be read: left alone */
	done.run(2026121904, null, 0);	/* before the keys */
	done.run(2026121905, null, 0);	/* all done */
	done.run(2026121906, null, null);	/* before events */
	const stat = d.db.prepare("INSERT INTO stats (serial, tlds, cc, " +
	    "generic, special, test, idn, signed, algorithms, digests, keys) " +
	    "VALUES (?, 0, 0, 0, 0, 0, 0, 0, '{}', '{}', ?)");
	stat.run(2026121904, null);
	stat.run(2026121905, "[]");
	stat.run(2026121906, "[]");
	const store = new CloudStore(d.d1, { put: async () => {} } as any);
	assert.deepEqual((await store.pending(10)).map((k) => k.serial),
	    [2026121906, 2026121904, 2026121903, 2026121902, 2026121900],
	    "newest first");
	assert.equal((await store.pending(1))[0].found, 7,
	    "our own fetch, filed before filed_at: found when fetched");
	await store.saveDerived({
		changes: { serial: 2026121900, previous: null,
		    nearest: 2026120100, fetchedAt: 1,
		    origin: "rootchanges", checks: 2, tlds: 2, lines: [],
		    rrsig: { added: 0, removed: 0 },
		    nsec: { added: 0, removed: 0 }, events: [] },
		added: 0, removed: 0, summary: "s", full: null, error: null,
		compliance: [],
		stats: { serial: 2026121900, tlds: 2,
		    kinds: { cc: 1, generic: 1, special: 0, test: 0 }, idn: 1,
		    signed: 1,
		    algorithms: { 8: 1 }, digests: { 2: 1 }, keys: [] },
	}, 5);
	assert.deepEqual((await store.pending(10)).map((k) => k.serial),
	    [2026121906, 2026121904, 2026121903, 2026121902]);
	assert.equal(d.db.prepare("SELECT nearest FROM changes WHERE serial = " +
	    "2026121900").get()!.nearest, 2026120100, "too far back to compare");
	assert.deepEqual((await store.statRows()).map((r) => ({ ...r }))
	    .slice(0, 1), [
		{ serial: 2026121900, tlds: 2, cc: 1, generic: 1, special: 0,
		    test: 0, idn: 1, signed: 1, algorithms: '{"8":1}',
		    digests: '{"2":1}', keys: "[]" },
	]);
	/* Events go into the log at the revision's time, and are replaced
	   when it is worked out again. */
	const ev = (text: string) => ({ tld: "nl", kind: "ns" as const, text,
	    short: "x" });
	const again = (events: ReturnType<typeof ev>[]) => store.saveDerived({
		changes: { serial: 2026121906, previous: 2026121905,
		    fetchedAt: 7, found: 9, origin: "rootchanges", checks: 2,
		    tlds: 2,
		    lines: [{ tld: "nl", text: "NS added." }],
		    rrsig: { added: 0, removed: 0 },
		    nsec: { added: 0, removed: 0 }, events },
		added: 1, removed: 0, summary: "s", full: null, error: null,
		stats: null, compliance: [{ check: "serial",
		verdict: "consistent", detail: "after 2026121905" }] }, 8);
	await again([ev("One."), ev("Two.")]);
	await again([ev("Three.")]);
	assert.deepEqual([...(await store.eventTexts([2026121906, 1]))],
	    [[2026121906, ["Three."]]]);
	assert.deepEqual([...(await store.eventsOf([2026121906]))].map(([k, v]) =>
	    [k, v.map((e) => ({ ...e }))]), [[2026121906, [{ kind: "ns",
	    tld: "nl", text: "Three." }]]], "with kind and TLD, for notes");
	assert.deepEqual(d.db.prepare("SELECT at, found, source, serial, ord " +
	    "FROM events").all().map((r: object) => ({ ...r })), [{ at: 7, found: 9,
	    source: "root zone", serial: 2026121906, ord: 0 }]);
	const row = await store.changes(2026121906);
	assert.equal(row?.events, 1);
	assert.equal(row?.headline, "x");
	assert.deepEqual((await store.pending(10)).map((k) => k.serial),
	    [2026121904, 2026121903, 2026121902], "classified");
});

test("Revisions are checked again after 0020, unless they could not be read",
    async (t) => {
	let d;
	try {
		d = await database(19);
	} catch {
		t.skip("node:sqlite needs Node.js 22.13 or later");
		return;
	}
	const add = d.db.prepare("INSERT INTO revisions (serial, sha256, " +
	    "kind, source, fetched_at, size, verified, detail, zonemd, anchor, " +
	    "provenance, object, quarantined) VALUES (?, ?, 'zone', 's', ?, 1, " +
	    "1, '', NULL, NULL, 'p', 'o', 0)");
	const done = d.db.prepare("INSERT INTO changes (serial, previous, " +
	    "fetched_at, computed_at, tlds, changed, apex, added, removed, " +
	    "rrsig_added, rrsig_removed, nsec_added, nsec_removed, summary, " +
	    "error, events, compliance) VALUES (?, NULL, 0, 0, 0, 0, 0, 0, 0, " +
	    "0, 0, 0, 0, '', ?, 0, ?)");
	add.run(2026121900, "a", 1);
	add.run(2026121901, "b", 2);
	done.run(2026121900, null, 5);
	done.run(2026121901, "broken", 0);
	d.db.prepare("INSERT INTO stats (serial, tlds, cc, generic, special, " +
	    "test, idn, signed, algorithms, digests, keys) VALUES (2026121900, " +
	    "0, 0, 0, 0, 0, 0, 0, '{}', '{}', '[]')").run();
	const store = new CloudStore(d.d1, {} as any);
	d.migrate(19);
	assert.deepEqual((await store.pending(10)).map((k) => k.serial),
	    [2026121900]);
	assert.deepEqual(d.db.prepare("SELECT serial, compliance FROM changes " +
	    "ORDER BY serial").all().map((r: any) => [r.serial, r.compliance]),
	    [[2026121900, null], [2026121901, 0]]);
});

test("0026 works out again what was compared across more than a week",
    async (t) => {
	let d;
	try {
		d = await database(25);
	} catch {
		t.skip("node:sqlite needs Node.js 22.13 or later");
		return;
	}
	const done = d.db.prepare("INSERT INTO changes (serial, previous, " +
	    "fetched_at, computed_at, tlds, changed, apex, added, removed, " +
	    "rrsig_added, rrsig_removed, nsec_added, nsec_removed, summary, " +
	    "error, events, compliance) VALUES (?, ?, 0, 0, 0, 0, 0, 0, 0, " +
	    "0, 0, 0, 0, '', NULL, 1, 0)");
	done.run(2026121900, 2023072501);	/* years apart */
	done.run(2023072501, 2023072401);
	done.run(2023072401, 2023071700);	/* a week to the day */
	done.run(2023071700, 2023070900);	/* eight days */
	done.run(2023070900, null);
	const ev = d.db.prepare("INSERT INTO events (at, source, serial, ord, " +
	    "tld, kind, text, short) VALUES (0, 'root zone', ?, 0, 'nl', 'ns', " +
	    "'t', 's')");
	const tc = d.db.prepare("INSERT INTO tld_changes (tld, serial, ord, " +
	    "text) VALUES ('nl', ?, 0, 't')");
	for (const s of [2026121900, 2023072501, 2023071700]) {
		ev.run(s);
		tc.run(s);
	}
	d.migrate(25);
	const left = (table: string) => d.db.prepare(`SELECT serial FROM ` +
	    `${table} ORDER BY serial`).all().map((r: any) => r.serial);
	assert.deepEqual(left("changes"), [2023070900, 2023072401, 2023072501]);
	assert.deepEqual(left("events"), [2023072501]);
	assert.deepEqual(left("tld_changes"), [2023072501]);
	assert.equal((d.db.prepare("SELECT nearest FROM changes WHERE serial = " +
	    "2023072501").get() as any).nearest, null);
});

test("0027 has the newest revision we fetched looked up for", async (t) => {
	let d;
	try {
		d = await database(26);
	} catch {
		t.skip("node:sqlite needs Node.js 22.13 or later");
		return;
	}
	const rev = d.db.prepare("INSERT INTO revisions (serial, sha256, " +
	    "kind, source, fetched_at, size, verified, detail, zonemd, " +
	    "anchor, provenance, object, quarantined, origin) VALUES (?1, ?1, " +
	    "'zone', 's', 0, 1, 1, '', NULL, NULL, 'p', ?1, 0, ?2)");
	rev.run(2026122100, "rootchanges");
	rev.run(2026122101, "rootchanges");
	const rec = d.db.prepare("INSERT INTO ns_recorded (serial, at) " +
	    "VALUES (?1, 0)");
	rec.run(2026122100);
	rec.run(2026122101);
	const name = d.db.prepare("INSERT INTO ns_names (name, first_serial, " +
	    "last_serial) VALUES (?1, ?2, ?2)");
	name.run("ns1.example", 2026122101);
	name.run("ns2.example", 2026122101);
	name.run("gone.example", 2026122100);
	d.migrate(26);
	assert.deepEqual(d.db.prepare("SELECT serial, name FROM ns_due ORDER " +
	    "BY name").all().map((r: any) => `${r.serial} ${r.name}`),
	    ["2026122101 ns1.example", "2026122101 ns2.example"]);
});

test("0028 works out again every revision we fetched", async (t) => {
	let d;
	try {
		d = await database(27);
	} catch {
		t.skip("node:sqlite needs Node.js 22.13 or later");
		return;
	}
	const rev = d.db.prepare("INSERT INTO revisions (serial, sha256, " +
	    "kind, source, fetched_at, size, verified, detail, zonemd, " +
	    "anchor, provenance, object, quarantined, origin) VALUES (?1, ?1, " +
	    "'zone', 's', ?1, 1, 1, '', NULL, NULL, 'p', ?1, 0, ?2)");
	rev.run(2026121900, "rootchanges");
	rev.run(2026121901, "rootchanges");
	rev.run(2026121800, "root-zone-history");
	const ch = d.db.prepare("INSERT INTO changes (serial, previous, " +
	    "fetched_at, computed_at, tlds, changed, apex, added, removed, " +
	    "rrsig_added, rrsig_removed, nsec_added, nsec_removed, summary, " +
	    "error, events, headline, compliance) VALUES (?1, ?2, ?3, 9, 1, 0, " +
	    "0, 0, 0, 1, 1, 0, 0, 's', NULL, 1, 'h', 15)");
	ch.run(2026121901, 2026121900, 1234);
	ch.run(2026121900, 2026121800, 1200);
	ch.run(2026121800, null, 1100);
	const stat = d.db.prepare("INSERT INTO stats (serial, tlds, cc, " +
	    "generic, special, test, idn, signed, algorithms, digests, keys) " +
	    "VALUES (?, 0, 0, 0, 0, 0, 0, 0, '{}', '{}', '[]')");
	for (const serial of [2026121901, 2026121900, 2026121800])
		stat.run(serial);
	/* pending() needs one; 0033 makes the real one. */
	d.db.exec("CREATE TABLE look (changes, seen, looked_at)");
	const store = new CloudStore(d.d1, {} as any);
	assert.deepEqual(await store.pending(10), [], "all worked out");
	d.db.exec("DROP TABLE look");
	d.migrate(27);
	assert.deepEqual(d.db.prepare("SELECT serial, events, fetched_at, " +
	    "summary FROM changes ORDER BY serial").all().map((r: any) =>
	    [r.serial, r.events, r.fetched_at, r.summary]), [
		[2026121800, 1, 1100, "s"],
		[2026121900, null, 1200, "s"],
		[2026121901, null, 1234, "s"],
	], "ours only, the rows kept, their times unchanged");
	assert.deepEqual((await store.pending(10)).map((k) => k.serial),
	    [2026121901, 2026121900], "pending again, newest first");
});

test("0022 drops the combined keys check, and checks again", async (t) => {
	let d;
	try {
		d = await database(21);
	} catch {
		t.skip("node:sqlite needs Node.js 22.13 or later");
		return;
	}
	const done = d.db.prepare("INSERT INTO changes (serial, previous, " +
	    "fetched_at, computed_at, tlds, changed, apex, added, removed, " +
	    "rrsig_added, rrsig_removed, nsec_added, nsec_removed, summary, " +
	    "error, events, compliance) VALUES (?, NULL, 0, 0, 0, 0, 0, 0, 0, " +
	    "0, 0, 0, 0, '', NULL, 0, 5)");
	done.run(2026121900);
	done.run(2026121901);
	d.db.prepare("UPDATE changes SET compliance = 0 WHERE serial = " +
	    "2026121901").run();
	const row = d.db.prepare("INSERT INTO compliance (serial, \"check\", " +
	    "verdict, detail) VALUES (2026121900, ?, 'consistent', '')");
	row.run("root-keys");
	row.run("serial");
	d.migrate(21);
	assert.deepEqual(d.db.prepare("SELECT \"check\" AS c FROM compliance")
	    .all().map((r: any) => r.c), ["serial"]);
	assert.deepEqual(d.db.prepare("SELECT compliance FROM changes ORDER " +
	    "BY serial").all().map((r: any) => r.compliance), [null, 0],
	    "one that could not be read is left alone");
});

test("Glue is checked again once its lookups are in", async (t) => {
	let d;
	try {
		d = await database();
	} catch {
		t.skip("node:sqlite needs Node.js 22.13 or later");
		return;
	}
	const H = 3_600_000, T0 = Date.UTC(2026, 11, 21);
	let now = T0;
	const store = new CloudStore(d.d1, {} as any, () => now);
	const add = d.db.prepare("INSERT INTO revisions (serial, sha256, " +
	    "kind, source, fetched_at, size, verified, detail, zonemd, anchor, " +
	    "provenance, object, quarantined) VALUES (?, ?, 'zone', 's', ?, 1, " +
	    "1, '', NULL, NULL, 'p', 'o', 0)");
	const done = d.db.prepare("INSERT INTO changes (serial, previous, " +
	    "fetched_at, computed_at, tlds, changed, apex, added, removed, " +
	    "rrsig_added, rrsig_removed, nsec_added, nsec_removed, summary, " +
	    "error, events, compliance) VALUES (?, NULL, ?, ?, 0, 0, 0, 0, 0, " +
	    "0, 0, 0, 0, '', NULL, 0, 15)");
	const stats = d.db.prepare("INSERT INTO stats (serial, tlds, cc, " +
	    "generic, special, test, idn, signed, algorithms, digests, keys) " +
	    "VALUES (?, 0, 0, 0, 0, 0, 0, 0, '{}', '{}', '[]')");
	for (const [serial, at] of [[2026121000, T0 - 10 * 24 * H],
	    [2026122100, T0]]) {
		add.run(serial, String(serial), at);
		done.run(serial, at, at + H);
		stats.run(serial);
	}
	const pending = async () => (await store.pending(10)).map((k) =>
	    k.serial);
	await store.recordDns("ns1.example", T0 + 30 * H, ["192.0.2.1"], "", true);
	await store.recordDns("ns1.example", T0 + 6 * H, ["192.0.2.9"], "", true);
	await store.recordDns("ns1.example", T0 + 2 * H, [], "", false);
	await store.recordDns("ns2.example", T0 - H, ["192.0.2.2"], "", true);
	assert.deepEqual([...await store.lookupsFor(2026122100, T0)], [["ns1.example",
	    ["192.0.2.9"]]], "the first answered, in the window");
	assert.deepEqual(await pending(), [], "the window is open");
	now = T0 + 48 * H;
	assert.deepEqual(await pending(), [2026122100],
	    "once it closes; not the revision from before the lookups");
	d.db.prepare("UPDATE changes SET computed_at = ?1").run(now);
	assert.deepEqual(await pending(), [], "and only once");
});

test("Compliance comes by day from the window's first day", async (t) => {
	let d;
	try {
		d = await database();
	} catch {
		t.skip("node:sqlite needs Node.js 22.13 or later");
		return;
	}
	const add = d.db.prepare("INSERT INTO revisions (serial, sha256, " +
	    "kind, source, fetched_at, size, verified, detail, zonemd, anchor, " +
	    "provenance, object, quarantined) VALUES (?, ?, 'zone', 's', ?, 1, " +
	    "1, '', NULL, NULL, 'p', 'o', 0)");
	const res = d.db.prepare("INSERT INTO compliance (serial, \"check\", " +
	    "verdict, detail) VALUES (?, ?, ?, ?)");
	add.run(2026111900, "a", 1);	/* before the window */
	add.run(2026122000, "b", 2);
	add.run(2026122001, "c", 3);
	add.run(2026122100, "d", 4);	/* held, not checked yet */
	res.run(2026111900, "ds-digest", "inconsistent", "old");
	res.run(2026122000, "ds-digest", "inconsistent", "SHA-1");
	res.run(2026122001, "ds-digest", "consistent", "");
	const store = new CloudStore(d.d1, {} as any);
	const r = await store.complianceRows(20261201);
	assert.deepEqual(r.days.map((x) => ({ ...x })).sort((a, b) =>
	    a.verdict.localeCompare(b.verdict)), [
		{ day: 20261220, check: "ds-digest", verdict: "consistent", n: 1 },
		{ day: 20261220, check: "ds-digest", verdict: "inconsistent", n: 1 },
	]);
	assert.deepEqual(r.held.map((x) => [x.day, x.n]),
	    [[20261220, 2], [20261221, 1]]);
	assert.deepEqual(r.newest.map((x) => x.serial), [2026122001]);
	assert.deepEqual(r.spans.map((x) => [x.first, x.last]),
	    [[2026111900, 2026122000]]);
	assert.deepEqual(r.progress, { checked: 3, held: 4, first: 2026111900,
	    last: 2026122001 });

	/* Bounded by a revision, as a picture is: nothing after it. */
	const to = await store.complianceRows(20261201, 2026122000);
	assert.deepEqual(to.days.map((x) => [x.day, x.verdict, x.n]),
	    [[20261220, "inconsistent", 1]]);
	assert.deepEqual(to.held.map((x) => [x.day, x.n]), [[20261220, 1]]);

	/* A window in 1993 takes a YYYYMMDD serial by its normal form. */
	add.run(19930310, "e", 5);
	add.run(19930311, "f", 6);
	res.run(19930310, "ds-digest", "consistent", "");
	res.run(19930311, "ds-digest", "consistent", "");
	const old = await store.complianceRows(19930311);
	assert.deepEqual(old.days.filter((x) => x.day < 20000000)
	    .map((x) => [x.day, x.n]), [[19930311, 1]]);
	assert.deepEqual(old.held.filter((x) => x.day < 20000000)
	    .map((x) => [x.day, x.n]), [[19930311, 1]]);
	assert.deepEqual(old.held.filter((x) => x.day > 20000000)
	    .map((x) => [x.day, x.n]),
	    [[20261119, 1], [20261220, 2], [20261221, 1]], "and every later day");
});

test("The feed has our revisions with events, and no others", async (t) => {
	let d;
	try {
		d = await database();
	} catch {
		t.skip("node:sqlite needs Node.js 22.13 or later");
		return;
	}
	const rev = d.db.prepare("INSERT INTO revisions (serial, sha256, " +
	    "kind, source, fetched_at, size, verified, detail, zonemd, anchor, " +
	    "provenance, object, quarantined) VALUES (?, ?, 'zone', 's', ?, 1, " +
	    "1, '', NULL, NULL, 'p', 'o', 0)");
	const chg = d.db.prepare("INSERT INTO changes (serial, previous, " +
	    "fetched_at, computed_at, tlds, changed, apex, added, removed, " +
	    "rrsig_added, rrsig_removed, nsec_added, nsec_removed, summary, " +
	    "error, events) VALUES (?, ?, 0, 0, 0, ?, ?, 0, 0, 0, 0, 0, 0, '', " +
	    "?, ?)");
	const rows: [number, number | null, number, number, string | null,
	    number | null][] = [
		[2026122000, null, 1, 0, null, null],	/* a baseline */
		[2026122001, 2026122000, 1, 0, null, 2],	/* events */
		[2026122002, 2026122001, 0, 0, null, 0],	/* signatures only */
		[2026122003, 2026122002, 1, 0, null, null],	/* not classified */
		[2026122100, 2026122003, 0, 1, null, null],	/* the apex, likewise */
		[2026122101, 2026122100, 1, 0, "failed", 1],	/* an error */
	];
	for (const [i, [serial, previous, changed, apex, error, events]] of
	    rows.entries()) {
		rev.run(serial, `h${i}`, i);
		chg.run(serial, previous, changed, apex, error, events);
	}
	const store = new CloudStore(d.d1, {} as any);
	const feed = await store.feedChanges(10);
	assert.deepEqual(feed.map((r) => r.serial),
	    [2026122100, 2026122003, 2026122001]);
	/* The same revisions the events page calls notable. */
	const all = await store.recentChanges(10);
	assert.deepEqual(all.filter(notable).map((r) => r.serial),
	    feed.map((r) => r.serial));
	assert.equal((await store.feedChanges(1)).length, 1);
});

test("Revisions from a source not yet usable are held but never shown",
    async (t) => {
	let d;
	try {
		d = await database();
	} catch {
		t.skip("node:sqlite needs Node.js 22.13 or later");
		return;
	}
	/* saveroot stands for a source not yet usable. */
	d.db.prepare("UPDATE sources SET usable = 0 WHERE name = 'saveroot'")
	    .run();
	const add = d.db.prepare("INSERT INTO revisions (serial, sha256, " +
	    "kind, source, fetched_at, size, verified, detail, zonemd, anchor, " +
	    "provenance, object, quarantined, origin) VALUES (?, ?, 'zone', " +
	    "'s', ?, 1, 1, '', NULL, NULL, 'p', ?, 0, ?)");
	add.run(2015010100, "a", 1, "zones/2015/2015010100.zone.gz", "saveroot");
	add.run(2026121900, "b", 2, "zones/2026/2026121900.zone.gz",
	    "rootchanges");
	/* Our own fetches need no origin: they are the default. */
	d.db.prepare("INSERT INTO revisions (serial, sha256, kind, source, " +
	    "fetched_at, size, verified, detail, zonemd, anchor, provenance, " +
	    "object, quarantined) VALUES (2026121901, 'c', 'zone', 's', 3, 1, " +
	    "1, '', NULL, NULL, 'p', 'zones/2026/2026121901.zone.gz', 0)").run();
	/*
	 * What was worked out from a revision stays if its source is taken
	 * back out (decision 0005), so the public queries of it check too.
	 */
	d.db.prepare("INSERT INTO changes (serial, previous, fetched_at, " +
	    "computed_at, tlds, changed, apex, added, removed, rrsig_added, " +
	    "rrsig_removed, nsec_added, nsec_removed, summary, error, events, " +
	    "compliance) VALUES (2015010100, NULL, 1, 0, 0, 0, 0, 0, 0, 0, 0, " +
	    "0, 0, '', NULL, 0, 0)").run();
	d.db.prepare("INSERT INTO tld_changes (tld, serial, ord, text) " +
	    "VALUES ('nl', 2015010100, 0, 'nl: x')").run();
	d.db.prepare("INSERT INTO stats (serial, tlds, cc, generic, special, " +
	    "test, idn, signed, algorithms, digests, keys) VALUES (2015010100, " +
	    "0, 0, 0, 0, 0, 0, 0, '{}', '{}', '[]')").run();
	const store = new CloudStore(d.d1, {} as any);
	const shown = async () => ({
		changes: (await store.changes(2015010100))?.serial ?? null,
		changesFor: (await store.changesFor([2015010100])).size,
		recent: (await store.recentChanges(10)).length,
		tld: (await store.tldLines("nl", 10)).length,
		stats: (await store.statRows()).length,
		revisions: (await store.revisions(10)).map((r) => r.serial),
		count: await store.count(),
		held: (await store.held()).map((h) => h.date),
		pending: (await store.pending(10)).map((k) => k.serial),
		before: (await store.before(2026121900))?.serial ?? null,
		older: (await store.neighbours(2026121900)).older,
		newer: (await store.neighbours(2010010100)).newer,
		copies: (await store.copies(2015010100)).length,
		download: (await store.byObject("zones/2015/2015010100.zone.gz"))
		    ?.serial ?? null,
	});
	assert.deepEqual(await shown(), {
		revisions: [2026121901, 2026121900], count: 2,
		held: [20261219], pending: [2026121901, 2026121900],
		before: null, older: null, newer: 2026121900, copies: 0,
		download: null, changes: null, changesFor: 0, recent: 0, tld: 0,
		stats: 0,
	});
	/*
	 * The poller's newest serial counts held revisions too, on purpose:
	 * a newer one from any source means a server behind it is behind.
	 */
	add.run(2026121902, "d", 4, "zones/2026/2026121902.zone.gz", "saveroot");
	assert.equal(await store.latest(), 2026121901, "but not unchecked ones");
	d.db.prepare("UPDATE revisions SET checks = 1 WHERE serial = 2026121902")
	    .run();
	assert.equal(await store.latest(), 2026121901, "nor by DNSSEC alone");
	d.db.prepare("UPDATE revisions SET checks = 2 WHERE serial = 2026121902")
	    .run();
	assert.equal(await store.latest(), 2026121902, "latest sees every source");
	d.db.prepare("DELETE FROM revisions WHERE serial = 2026121902").run();
	assert.deepEqual((await store.sources()).map((s) => s.name),
	    ["rootchanges", "root-zone-history", "tldr", "tldr-2",
	    "tuatara"]);
	assert.deepEqual((await store.sourceHeld()).map((r) => r.origin),
	    ["rootchanges"]);
	assert.deepEqual((await store.revisions(10)).map((r) => r.origin),
	    ["rootchanges", "rootchanges"]);
	/* Once the source is allowed, its revisions are shown like ours. */
	d.db.prepare("UPDATE sources SET usable = 1 WHERE name = 'saveroot'")
	    .run();
	assert.deepEqual(await shown(), {
		revisions: [2026121901, 2026121900, 2015010100], count: 3,
		held: [20150101, 20261219],
		pending: [2026121901, 2026121900],	/* 2015010100 is done */
		before: 2015010100, older: 2015010100, newer: 2015010100, copies: 1,
		download: null, changes: 2015010100, changesFor: 1, recent: 0,
		tld: 0, stats: 1,
	}, "shown, but its files not offered as received, nor in the feeds");
	/* The feeds offer our own fetches alone. */
	d.db.prepare("INSERT INTO changes (serial, previous, fetched_at, " +
	    "computed_at, tlds, changed, apex, added, removed, rrsig_added, " +
	    "rrsig_removed, nsec_added, nsec_removed, summary, error) VALUES " +
	    "(2026121900, 2015010100, 2, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, '', " +
	    "NULL)").run();
	d.db.prepare("INSERT INTO tld_changes (tld, serial, ord, text) " +
	    "VALUES ('nl', 2026121900, 0, 'nl: y')").run();
	assert.deepEqual((await store.recentChanges(10)).map((r) => r.serial),
	    [2026121900]);
	assert.deepEqual((await store.tldLines("nl", 10)).map((r) => r.serial),
	    [2026121900]);
	d.db.prepare("DELETE FROM tld_changes WHERE serial = 2026121900").run();
	d.db.prepare("DELETE FROM changes WHERE serial = 2026121900").run();
	/* Not even once its terms allow derived data (decision 0010). */
	d.db.prepare("UPDATE sources SET derived = 1 WHERE name = " +
	    "'saveroot'").run();
	assert.equal((await shown()).download, null);
	assert.equal((await store.copies(2015010100))[0].derived, 1);
	assert.equal((await store.sources())[2].derived, 1);
	assert.equal((await store.sources())[0].derived, 1,
	    "our own fetches allow derived data");
	assert.equal((await store.byObject("zones/2026/2026121900.zone.gz"))
	    ?.serial, 2026121900, "our own fetches are");
	assert.deepEqual((await store.sources()).map((s) => s.name),
	    ["rootchanges", "root-zone-history", "saveroot", "tldr",
	    "tldr-2", "tuatara"],
	    "ours first, then usable ones");
	assert.deepEqual((await store.sourceHeld()).map((r) => ({ ...r })), [
		{ origin: "rootchanges", date: 20261219, n: 2, first: 2026121900,
		    last: 2026121901 },
		{ origin: "saveroot", date: 20150101, n: 1, first: 2015010100,
		    last: 2015010100 },
	]);
	const sources = d.db.prepare("SELECT name, usable FROM sources ORDER " +
	    "BY name").all().map((r: any) => `${r.name} ${r.usable}`);
	assert.deepEqual(sources, ["root-zone-history 1", "rootchanges 1",
	    "saveroot 1", "saveroot-journal 0", "tldr 1", "tldr-2 1",
	    "tuatara 1"]);
});

test("A revision saved with an archive's origin is held, not shown",
    async (t) => {
	let d;
	try {
		d = await database();
	} catch {
		t.skip("node:sqlite needs Node.js 22.13 or later");
		return;
	}
	/* saveroot stands for a source not yet usable. */
	d.db.prepare("UPDATE sources SET usable = 0 WHERE name = 'saveroot'")
	    .run();
	const put: string[] = [];
	const store = new CloudStore(d.d1, {
		put: async (_k: string, _b: unknown, o: any) => {
			put.push(o.customMetadata.origin);
		},
	} as any, () => 1234567);
	const rev = (serial: number, origin: string) => ({
		serial, sha256: String(serial), kind: "zone" as const, source: "s",
		fetchedAt: 1, size: 1, verified: true, checks: 2, detail: "", zonemd: null,
		anchor: null, provenance: "p", origin, dataSource: `${origin}.example`,
	});
	await store.save(rev(2015010100, "saveroot"), new Uint8Array(1));
	await store.save(rev(2026121900, "rootchanges"), new Uint8Array(1));
	assert.deepEqual(put, ["saveroot", "rootchanges"]);
	assert.deepEqual((await store.revisions(10)).map((r) => r.serial),
	    [2026121900]);
	assert.equal(await store.latest(), 2026121900);
	assert.deepEqual(d.db.prepare("SELECT origin FROM revisions ORDER BY " +
	    "serial").all().map((r: any) => r.origin),
	    ["saveroot", "rootchanges"]);
	assert.equal((await store.revisions(10))[0].confidence, 5,
	    "ZONEMD and DNSSEC checked");
	assert.deepEqual(d.db.prepare("SELECT data_source FROM revisions " +
	    "ORDER BY serial").all().map((r: any) => r.data_source),
	    ["saveroot.example", "rootchanges.example"]);
	assert.deepEqual(d.db.prepare("SELECT DISTINCT filed_at FROM " +
	    "revisions").all().map((r: any) => r.filed_at), [1234567],
	    "each copy says when it was filed");
});

test("Revisions are worked out only from a usable source's copy",
    async (t) => {
	let d;
	try {
		d = await database();
	} catch {
		t.skip("node:sqlite needs Node.js 22.13 or later");
		return;
	}
	const add = d.db.prepare("INSERT INTO revisions (serial, sha256, " +
	    "kind, source, fetched_at, size, verified, detail, zonemd, anchor, " +
	    "provenance, object, quarantined, origin) VALUES (?, ?, 'zone', " +
	    "'s', ?, 1, 1, '', NULL, NULL, 'p', ?, 0, ?)");
	/* Held copy first: the earliest usable copy is still ours. */
	add.run(2026121900, "a", 1, "held-a", "saveroot");
	add.run(2026121900, "b", 5, "ours-b", "rootchanges");
	/* Fetched at the same moment: ours alone, and only once. */
	add.run(2026121901, "c", 7, "held-c", "saveroot");
	add.run(2026121901, "d", 7, "ours-d", "rootchanges");
	const store = new CloudStore(d.d1, {} as any);
	assert.deepEqual((await store.pending(10)).map((k) => k.object),
	    ["ours-d", "ours-b"]);
});

test("The best checked copy is worked from, ours before an archive's",
    async (t) => {
	let d;
	try {
		d = await database();
	} catch {
		t.skip("node:sqlite needs Node.js 22.13 or later");
		return;
	}
	d.db.prepare("UPDATE sources SET usable = 1 WHERE name = 'saveroot'")
	    .run();
	const add = d.db.prepare("INSERT INTO revisions (serial, sha256, " +
	    "kind, source, fetched_at, size, verified, detail, zonemd, anchor, " +
	    "provenance, object, quarantined, origin, checks) VALUES (?, ?, " +
	    "'zone', 's', ?, 1, 0, '', NULL, NULL, 'p', ?, ?, ?, ?)");
	/* Better checked wins over fetched first. */
	add.run(2015010100, "a", 1, "a-0", 0, "saveroot", 0);
	add.run(2015010100, "b", 2, "b-1", 0, "saveroot", 1);
	/* Checked as well: ours wins over the archive's, though later. */
	add.run(2015010101, "c", 1, "c-arch", 0, "saveroot", 2);
	add.run(2015010101, "d", 9, "d-ours", 0, "rootchanges", 2);
	/* A quarantined copy is never preferred, however checked. */
	add.run(2015010102, "e", 1, "e-bad", 1, "rootchanges", 2);
	add.run(2015010102, "f", 2, "f-ok", 0, "saveroot", 0);
	/* Ties go to the first fetched. */
	add.run(2015010103, "g", 5, "g-later", 0, "saveroot", 1);
	add.run(2015010103, "h", 4, "h-first", 0, "saveroot", 1);
	/* Only quarantined: nothing to work from. */
	add.run(2015010104, "i", 1, "i-bad", 1, "saveroot", 0);
	/* Fetched at the same moment: the lower SHA-256. */
	add.run(2015010105, "k", 3, "k-higher", 0, "saveroot", 1);
	add.run(2015010105, "j", 3, "j-lower", 0, "saveroot", 1);
	const store = new CloudStore(d.d1, {} as any);
	assert.deepEqual((await store.pending(10)).map((k) => k.object),
	    ["j-lower", "h-first", "f-ok", "d-ours", "b-1"]);
	assert.equal((await store.before(2015010103))?.object, "f-ok");
	assert.equal((await store.before(2015010105))?.object, "h-first");
	assert.equal(await store.before(2015010100), null);
});

test("Revisions filed before checks were graded count as checked both ways",
    async (t) => {
	let d;
	try {
		d = await database(5);
	} catch {
		t.skip("node:sqlite needs Node.js 22.13 or later");
		return;
	}
	const add = d.db.prepare("INSERT INTO revisions (serial, sha256, " +
	    "kind, source, fetched_at, size, verified, detail, zonemd, anchor, " +
	    "provenance, object, quarantined) VALUES (?, ?, 'zone', 's', 1, 1, " +
	    "?, '', NULL, NULL, 'p', 'o', ?)");
	add.run(2026121900, "a", 1, 0);
	add.run(2026121901, "b", 0, 1);
	d.migrate(5);
	assert.deepEqual(d.db.prepare("SELECT serial, checks, content FROM " +
	    "revisions ORDER BY serial").all().map((r: any) => ({ ...r })), [
		{ serial: 2026121900, checks: 2, content: null },
		{ serial: 2026121901, checks: 0, content: null },
	]);
});

test("Revisions held before confidence get it from their checks",
    async (t) => {
	let d;
	try {
		d = await database(8);
	} catch {
		t.skip("node:sqlite needs Node.js 22.13 or later");
		return;
	}
	const add = d.db.prepare("INSERT INTO revisions (serial, sha256, " +
	    "kind, source, fetched_at, size, verified, detail, zonemd, anchor, " +
	    "provenance, object, quarantined, checks) VALUES (?, ?, 'zone', " +
	    "'s', 1, 1, 0, '', NULL, NULL, 'p', 'o', 0, ?)");
	add.run(2026121900, "a", 2);
	add.run(2015010100, "b", 1);
	add.run(2005010100, "c", 0);
	d.migrate(8);
	assert.deepEqual(d.db.prepare("SELECT serial, confidence FROM " +
	    "revisions ORDER BY serial").all().map((r: any) =>
	    `${r.serial} ${r.confidence}`),
	    ["2005010100 1", "2015010100 3", "2026121900 5"],
	    "0009 gave 4 for DNSSEC alone; 0025 gives a lone copy 3");
});

test("Every copy, held or not, is put in canonical form once",
    async (t) => {
	let d;
	try {
		d = await database();
	} catch {
		t.skip("node:sqlite needs Node.js 22.13 or later");
		return;
	}
	const add = d.db.prepare("INSERT INTO revisions (serial, sha256, " +
	    "kind, source, fetched_at, size, verified, detail, zonemd, anchor, " +
	    "provenance, object, quarantined, origin) VALUES (?, ?, 'zone', " +
	    "'s', ?, 1, 1, '', NULL, NULL, 'p', ?, ?, ?)");
	add.run(2026121900, "b", 2, "o-b", 0, "rootchanges");
	add.run(2015010100, "a", 1, "o-a", 0, "saveroot");
	add.run(2026121900, "c", 1, "o-c", 1, "rootchanges");
	const put: string[] = [];
	const heads = new Set<string>();
	const store = new CloudStore(d.d1, {
		head: async (k: string) => heads.has(k) ? {} : null,
		put: async (k: string) => {
			heads.add(k);
			put.push(k);
		},
	} as any);
	assert.deepEqual((await store.uncanonical(10)).map((u) => u.object),
	    ["o-a", "o-c", "o-b"], "by serial, then first fetched");
	await store.putCanonical("ab".repeat(32), new Uint8Array(1));
	await store.putCanonical("ab".repeat(32), new Uint8Array(1));
	assert.deepEqual(put, [`canonical/ab/${"ab".repeat(32)}.zone.gz`]);
	await store.setContent(2026121900, "c", "ab".repeat(32));
	await store.setContent(2015010100, "a", "");
	assert.deepEqual((await store.uncanonical(10)).map((u) => u.object),
	    ["o-b"]);
	assert.equal((await store.copies(2026121900)).find((r) =>
	    r.sha256 === "c")?.content, "ab".repeat(32));
});

test("held counts sources and confidence; filling finds recent back-fill",
    async (t) => {
	let d;
	try {
		d = await database();
	} catch {
		t.skip("node:sqlite needs Node.js 22.13 or later");
		return;
	}
	const add = d.db.prepare("INSERT INTO revisions (serial, sha256, " +
	    "kind, source, fetched_at, size, verified, detail, zonemd, anchor, " +
	    "provenance, object, quarantined, origin, confidence, filed_at) " +
	    "VALUES (?, ?, 'zone', 's', 0, 1, 1, '', NULL, NULL, 'p', ?, 0, " +
	    "?, ?, ?)");
	const H = 3600000, now = 100 * H;
	add.run(2005010100, "a", "o1", "root-zone-history", 4, now - 10);
	add.run(2005010100, "b", "o2", "rootchanges", 1, null);
	add.run(2005010101, "c", "o3", "root-zone-history", 1, now - H);
	/* A second copy of a serial, differing: still one zone. */
	add.run(2005010101, "c2", "o6", "root-zone-history", 1, now - H);
	add.run(2005010200, "d", "o4", "root-zone-history", 5, now - H - 1);
	add.run(2005010300, "e", "o5", "rootchanges", 5, now);
	const store = new CloudStore(d.d1, {} as any, () => now);
	assert.deepEqual((await store.held()).map((h) => ({ ...h })), [
		/* Two sources for 00, one for 01: the day counts one. */
		{ date: 20050101, n: 2, sources: 1, best: 4, low: 1 },
		{ date: 20050102, n: 1, sources: 1, best: 5, low: 5 },
		{ date: 20050103, n: 1, sources: 1, best: 5, low: 5 },
	]);
	/* Our own fetches never count, nor copies filed over an hour ago. */
	assert.deepEqual((await store.filling(now - H)).map((f) => ({ ...f })),
	    [{ source: "root-zone-history", zones: 2, first: 2005010100,
	    last: 2005010101 }]);
});

test("Data sources are filled in for copies filed before they were kept",
    async (t) => {
	let d;
	try {
		d = await database(11);
	} catch {
		t.skip("node:sqlite needs Node.js 22.13 or later");
		return;
	}
	const add = d.db.prepare("INSERT INTO revisions (serial, sha256, " +
	    "kind, source, fetched_at, size, verified, detail, provenance, " +
	    "object, quarantined, origin, checks, confidence) VALUES (?, ?, " +
	    "'zone', ?, 0, 1, 0, '', 'p', 'o', 0, ?, 0, 1)");
	add.run(2026121900, "a", "https://www.internic.net/domain/root.zone",
	    "rootchanges");
	add.run(2026121900, "b", "AXFR from k.root-servers.net (193.0.14.129)",
	    "rootchanges");
	add.run(2026121901, "c", "AXFR from lax.xfr.dns.icann.org " +
	    "(2620:0:2d0:202::132)", "rootchanges");
	add.run(2011072023, "d", "a file", "root-zone-history");
	add.run(2011072100, "e", "a file", "root-zone-history");
	add.run(2016071400, "f", "AXFR from b.root-servers.net, in x", "tldr");
	d.migrate(11);
	assert.deepEqual(d.db.prepare("SELECT sha256, data_source FROM " +
	    "revisions ORDER BY sha256").all().map((r: any) =>
	    `${r.sha256} ${r.data_source}`), ["a www.internic.net",
	    "b k.root-servers.net", "c lax.xfr.dns.icann.org", "d unknown",
	    "e IANA", "f unknown"]);
	assert.equal(d.db.prepare("SELECT count(*) AS n FROM shown").get().n, 6,
	    "the views still work");
});

test("The records served unpack as the header, then the records", async () => {
	const kept = await gzip(new TextEncoder().encode(". 86400 IN SOA a. b. 1 2 3 4 5\n"));
	const f = await recordsFile("; Root zone 1\n", kept);
	assert.equal(new TextDecoder().decode(await gunzip(f)),
	    "; Root zone 1\n. 86400 IN SOA a. b. 1 2 3 4 5\n");
});

test("Each serial's copies are graded together once their records are " +
    "known, from usable sources alone", async (t) => {
	let d;
	try {
		d = await database();
	} catch {
		t.skip("node:sqlite needs Node.js 22.13 or later");
		return;
	}
	d.db.exec("UPDATE sources SET usable = 1 WHERE name = 'tldr'");
	d.db.exec("UPDATE sources SET usable = 0 WHERE name = 'saveroot'");
	const add = d.db.prepare("INSERT INTO revisions (serial, sha256, " +
	    "kind, source, fetched_at, size, verified, detail, zonemd, anchor, " +
	    "provenance, object, quarantined, origin, data_source, checks, " +
	    "graded) VALUES (2005010100, ?, 'zone', 's', 0, 1, 0, '', NULL, " +
	    "NULL, 'p', 'o', ?, ?, ?, 0, 2)");
	add.run("a", 0, "root-zone-history", "unknown");
	add.run("b", 0, "tldr", "b.root-servers.net");
	add.run("c", 0, "tldr", "k.root-servers.net");
	add.run("d", 0, "saveroot", "unknown");	/* not usable */
	add.run("e", 1, "tldr", "f.root-servers.net");	/* quarantined */
	const store = new CloudStore(d.d1, {} as any);
	const grades = () => d.db.prepare("SELECT sha256, confidence, " +
	    "agreeing, graded FROM revisions ORDER BY sha256").all()
	    .map((r: any) => `${r.sha256} ${r.confidence} ${r.agreeing} ` +
	    `${r.graded}`);
	for (const h of ["a", "b", "d", "e"])
		await store.setContent(2005010100, h, "x");
	assert.deepEqual(grades(), ["a 2 2 2", "b 2 2 2", "c 1 1 2",
	    "d 3 3 2", "e 1 0 2"]);
	/* A third independent copy agrees. */
	await store.setContent(2005010100, "c", "x");
	assert.deepEqual(grades(), ["a 3 3 2", "b 3 3 2", "c 3 3 2",
	    "d 3 4 2", "e 1 0 2"]);
	assert.deepEqual(await store.ungraded(10), []);
	/* saveroot becomes usable: its serials are graded again. */
	d.db.exec("UPDATE sources SET usable = 1 WHERE name = 'saveroot'");
	assert.deepEqual(await store.ungraded(10), [2005010100]);
	await store.regrade(2005010100);
	assert.deepEqual(grades(), ["a 3 4 2", "b 3 4 2", "c 3 4 2",
	    "d 3 4 2", "e 1 0 2"]);
	assert.deepEqual(await store.ungraded(10), []);
});

test("Migration 0025 grades each copy as if alone, to be graded again",
    async (t) => {
	let d;
	try {
		d = await database(24);
	} catch {
		t.skip("node:sqlite needs Node.js 22.13 or later");
		return;
	}
	const add = d.db.prepare("INSERT INTO revisions (serial, sha256, " +
	    "kind, source, fetched_at, size, verified, detail, zonemd, anchor, " +
	    "provenance, object, quarantined, checks, confidence) VALUES (?, ?, " +
	    "'zone', 's', 1, 1, 0, '', NULL, NULL, 'p', 'o', ?, ?, ?)");
	add.run(2026121900, "a", 0, 2, 5);
	add.run(2015010100, "b", 0, 1, 4);
	add.run(2005010100, "c", 0, 0, 1);
	add.run(2015010200, "d", 1, 0, 1);
	d.migrate(24);
	assert.deepEqual(d.db.prepare("SELECT serial, confidence, agreeing, " +
	    "graded FROM revisions ORDER BY serial").all().map((r: any) =>
	    `${r.serial} ${r.confidence} ${r.agreeing} ${r.graded}`),
	    ["2005010100 1 1 0", "2015010100 3 1 0", "2015010200 1 0 0",
	    "2026121900 5 1 0"]);
	const store = new CloudStore(d.d1, {} as any);
	assert.deepEqual(await store.ungraded(2),
	    [2026121900, 2015010200]);
	/* The views carry the new columns. */
	assert.equal((await store.copies(2026121900))[0].agreeing, 1);
});

test("A copy filed is graded with its serial's others, even if its " +
    "records are never worked out", async (t) => {
	let d;
	try {
		d = await database();
	} catch {
		t.skip("node:sqlite needs Node.js 22.13 or later");
		return;
	}
	const store = new CloudStore(d.d1, new MemoryBucket() as any);
	await store.save({ serial: 2026122100, sha256: "a", kind: "zone",
	    source: "s", fetchedAt: 0, size: 1, verified: false, checks: 1,
	    detail: "", zonemd: null, anchor: 19036, provenance: "p",
	    origin: "rootchanges", dataSource: "www.internic.net" },
	    new Uint8Array(1));
	assert.deepEqual(d.db.prepare("SELECT confidence, agreeing, graded " +
	    "FROM revisions").all().map((r: any) => ({ ...r })),
	    [{ confidence: 3, agreeing: 1, graded: 0 }]);
	assert.deepEqual(await store.ungraded(10), [2026122100]);
	await store.setContent(2026122100, "a", "x");
	assert.deepEqual(await store.ungraded(10), []);
});

test("Copies filed at once never write over one another", async (t) => {
	let d;
	try {
		d = await database();
	} catch {
		t.skip("node:sqlite needs Node.js 22.13 or later");
		return;
	}
	const bucket = new MemoryBucket();
	const store = new CloudStore(d.d1, bucket as any);
	const rev = (sha256: string, origin: string) => ({ serial: 2016072601,
	    sha256, kind: "zone" as const, source: "s", fetchedAt: 0, size: 1,
	    verified: false, checks: 1, detail: "", zonemd: null, anchor: null,
	    provenance: "p", origin, dataSource: "unknown" });
	/* Two runs, each filing a different copy, both taking it as the first. */
	await Promise.all([
		store.save(rev("a".repeat(64), "root-zone-history"),
		    new Uint8Array([1])),
		store.save(rev("b".repeat(64), "saveroot"), new Uint8Array([2])),
	]);
	/* And the same copy twice. */
	await Promise.all([
		store.save(rev("c".repeat(64), "tldr"), new Uint8Array([3])),
		store.save(rev("c".repeat(64), "tldr"), new Uint8Array([3])),
	]);
	const rows = d.db.prepare("SELECT sha256, object FROM revisions " +
	    "ORDER BY sha256").all().map((r: any) => `${r.sha256[0]} ${r.object}`);
	/* Either of the first two may win the plain name; the other is hashed. */
	const plain = (x: string) => `${x} zones/2016/2016072601.zone.gz`;
	const hashed = (x: string) =>
	    `${x} zones/2016/2016072601-${x.repeat(16)}.zone.gz`;
	assert.ok([[plain("a"), hashed("b")], [hashed("a"), plain("b")]]
	    .some((w) => w[0] === rows[0] && w[1] === rows[1]), rows.join("; "));
	assert.equal(rows[2], hashed("c"));
	for (const r of d.db.prepare("SELECT sha256, object FROM " +
	    "revisions").all() as any[])
		assert.equal(bucket.objects.get(r.object)!.customMetadata!.sha256,
		    r.sha256, r.object);
	assert.equal(bucket.objects.size, 3);
});

test("A copy whose object was written before its row is filed under it",
    async (t) => {
	let d;
	try {
		d = await database();
	} catch {
		t.skip("node:sqlite needs Node.js 22.13 or later");
		return;
	}
	const bucket = new MemoryBucket();
	const sha256 = "d".repeat(64);
	await bucket.put("zones/2016/2016072601.zone.gz", new Uint8Array([9]),
	    { customMetadata: { sha256 } });
	const store = new CloudStore(d.d1, bucket as any);
	await store.save({ serial: 2016072601, sha256, kind: "zone",
	    source: "s", fetchedAt: 0, size: 1, verified: false, checks: 1,
	    detail: "", zonemd: null, anchor: null, provenance: "p",
	    origin: "rootchanges", dataSource: "unknown" }, new Uint8Array([9]));
	assert.deepEqual(d.db.prepare("SELECT object FROM revisions").all()
	    .map((r: any) => r.object), ["zones/2016/2016072601.zone.gz"]);
	assert.equal(bucket.objects.size, 1);
});

test("A copy whose names both hold other bytes is not filed", async (t) => {
	let d;
	try {
		d = await database();
	} catch {
		t.skip("node:sqlite needs Node.js 22.13 or later");
		return;
	}
	const bucket = new MemoryBucket();
	const sha256 = "e".repeat(64);
	await bucket.put("zones/2016/2016072601.zone.gz", new Uint8Array([1]),
	    { customMetadata: { sha256: "1".repeat(64) } });
	await bucket.put(`zones/2016/2016072601-${"e".repeat(16)}.zone.gz`,
	    new Uint8Array([2]), { customMetadata: { sha256: "2".repeat(64) } });
	const store = new CloudStore(d.d1, bucket as any);
	await assert.rejects(store.save({ serial: 2016072601, sha256,
	    kind: "zone", source: "s", fetchedAt: 0, size: 1, verified: false,
	    checks: 1, detail: "", zonemd: null, anchor: null, provenance: "p",
	    origin: "rootchanges", dataSource: "unknown" }, new Uint8Array([3])),
	    /holds other bytes/);
	assert.deepEqual(d.db.prepare("SELECT * FROM revisions").all(), []);
	assert.equal(bucket.objects.get("zones/2016/2016072601.zone.gz")!
	    .customMetadata!.sha256, "1".repeat(64));
});

/*
 * D1 charges for each row read, so what runs every minute, for every
 * zone filed or for every page a robot fetches must use an index, not
 * read every revision held. In December 2026 these read billions of rows
 * a day.
 */
test("What runs often does not read the whole archive", async (t) => {
	let d: any;
	try {
		d = await database();
	} catch {
		t.skip("node:sqlite needs Node.js 22.13 or later");
		return;
	}
	const scans: string[] = [];
	const watched = (st: any, sql: string): any => ({
		bind: (...a: unknown[]) => watched(st.bind(...a), sql),
		all: () => st.all(), run: () => st.run(),
		first: (c?: string) => st.first(c),
	});
	const d1 = { batch: d.d1.batch, prepare: (sql: string) => {
		const plan = d.db.prepare(`EXPLAIN QUERY PLAN ${sql}`).all() as
		    { detail: string }[];
		/* All of the partial index is only what has no canonical form. */
		scans.push(...plan.filter((p) =>
		    /^SCAN (r|c|revisions|compliance|changes)\b/.test(p.detail) &&
		    !/INDEX revisions_uncanonical/.test(p.detail))
		    .map((p) => `${p.detail}: ${sql}`));
		return watched(d.d1.prepare(sql), sql);
	} };
	const add = d.db.prepare("INSERT INTO revisions (serial, sha256, " +
	    "kind, source, fetched_at, size, verified, detail, zonemd, anchor, " +
	    "provenance, object, quarantined, content) VALUES (?, ?, 'zone', " +
	    "'s', 0, 1, 1, '', NULL, NULL, 'p', ?, ?, 'c')");
	for (const s of [2026121900, 2026121901, 2026122000, 2026122100])
		add.run(s, "a", `zones/2026/${s}.zone.gz`, 0);
	add.run(2026122001, "a", "quarantine/2026122001-a.zone.gz", 1);
	const store = new CloudStore(d1 as any, {} as any);
	assert.equal((await store.before(2026122100))?.serial, 2026122000,
	    "passing over one in quarantine");
	assert.equal(await store.before(2026121900), null);
	assert.equal((await store.unrecordedNewest())?.serial, 2026122100);
	d.db.prepare("INSERT INTO ns_recorded (serial, at) VALUES " +
	    "(2026122100, 0)").run();
	assert.equal(await store.unrecordedNewest(), null);
	await store.rederiveAfter(2026121900);
	await store.rederiveAfter(2026122100);
	await store.changes(2026121900);
	await store.changesFor([2026121900, 2026121901]);
	await store.copies(2026121900);
	await store.neighbours(2026121900);
	await store.tldLines("nl", 10);
	assert.equal((await store.byObject("zones/2026/2026121900.zone.gz"))
	    ?.serial, 2026121900);
	assert.equal((await store.byObject("quarantine/2026122001-a.zone.gz"))
	    ?.serial, 2026122001, "a hash in its name, after the serial");
	await store.uncanonical(10);
	await store.ungraded(10);
	assert.deepEqual(scans, []);
	/*
	 * pending() does read the revisions and the changes, once each, to
	 * find what is missing; what it must not do is sort every copy.
	 */
	await store.pending(10);
	assert.equal(scans.length, 2);
	const plan = (sql: string) => (d.db.prepare(`EXPLAIN QUERY PLAN ${sql}`)
	    .all() as { detail: string }[]).map((p) => p.detail).join("; ");
	assert.match(plan("SELECT serial, sha256, kind, object FROM revisions " +
	    "WHERE content IS NULL ORDER BY serial, fetched_at LIMIT 10"),
	    /revisions_uncanonical/);
});

test("The big pages' rows are made once, when something has changed",
    async (t) => {
	let d: any;
	try {
		d = await database();
	} catch {
		t.skip("node:sqlite needs Node.js 22.13 or later");
		return;
	}
	const MIN = 60_000;
	let now = Date.UTC(2026, 11, 21, 12);
	const bucket = new MemoryBucket();
	let asked = 0;
	const store = new CloudStore({ batch: d.d1.batch, prepare: (q: string) => {
		asked++;
		return d.d1.prepare(q);
	} } as any, bucket as any, () => now);
	const add = async (serial: number) => store.save({ serial,
	    sha256: `h${serial}`, kind: "zone", source: "s", fetchedAt: now,
	    size: 1, verified: true, checks: 2, detail: "", zonemd: null,
	    anchor: null, provenance: "p", origin: "rootchanges",
	    dataSource: "x" }, new Uint8Array([1]));
	await add(2026122000);
	assert.equal((await pageRows(store, "held", now)).count, 1,
	    "from D1, before any are kept");
	assert.equal(await keepPageRows(store, now), true, "never made");
	asked = 0;
	assert.equal((await pageRows(store, "held", now)).count, 1);
	assert.equal((await pageRows(store, "compliance", now)).from, 20261101);
	await pageRows(store, "stats", now);
	await pageRows(store, "sources", now);
	assert.equal(asked, 0, "a page asks D1 for none of them");

	now += MIN;
	assert.equal(await keepPageRows(store, now), false, "nothing changed");
	await add(2026122001);
	now += MIN;
	assert.equal(await keepPageRows(store, now), false, "too soon");
	assert.equal((await pageRows(store, "held", now)).count, 1);
	now += 12 * MIN;
	assert.equal(await keepPageRows(store, now), true, "changed, and time");
	assert.equal((await pageRows(store, "held", now)).count, 2);
	now += 30 * MIN;
	assert.equal(await keepPageRows(store, now), false, "nothing since");
	d.db.prepare("UPDATE sources SET usable = 0 WHERE name = 'rootchanges'")
	    .run();
	assert.equal(await keepPageRows(store, now), true, "a source withdrawn");
	assert.equal((await pageRows(store, "held", now)).count, 0);
	now += MIN;
	d.db.prepare("INSERT INTO sources (name, title, url, credit, usable, " +
	    "note) VALUES ('new', 'n', '', '', 1, '')").run();
	assert.equal(await keepPageRows(store, now), true, "a source added");
	now += 6 * 60 * MIN;
	assert.equal(await keepPageRows(store, now), true, "old");

	/* A new month moves the compliance window. */
	now = Date.UTC(2027, 0, 1, 0, 0, 30);
	assert.equal((await pageRows(store, "compliance", now)).from, 20261201,
	    "not last month's");
	assert.equal(await keepPageRows(store, now), true);
	bucket.objects.get("derived/pages/held.json")!.body =
	    new TextEncoder().encode("{");
	assert.equal((await pageRows(store, "held", now)).count, 0,
	    "from D1 if what is kept is broken");
});

test("Revisions to work out are looked for only when there may be some",
    async (t) => {
	let d: any;
	try {
		d = await database();
	} catch {
		t.skip("node:sqlite needs Node.js 22.13 or later");
		return;
	}
	let now = Date.UTC(2026, 11, 21, 12);
	let looks = 0;
	const store = new CloudStore({ batch: d.d1.batch, prepare: (q: string) => {
		if (/FROM shown r WHERE/.test(q))
			looks++;
		return d.d1.prepare(q);
	} } as any, new MemoryBucket() as any, () => now);
	const run = (sql: string) => d.db.prepare(sql).run();
	const file = (serial: number) => run("INSERT INTO revisions (serial, " +
	    "sha256, kind, source, fetched_at, size, verified, detail, " +
	    `provenance, object, quarantined, origin, checks) VALUES (${serial}, ` +
	    `'h${serial}', 'zone', 's', ${now}, 1, 1, '', 'p', 'o${serial}', ` +
	    "0, 'rootchanges', 2)");
	const done = (serial: number) => {
		run("INSERT OR REPLACE INTO stats (serial, tlds, cc, generic, " +
		    "special, test, idn, signed, algorithms, digests, keys) " +
		    `VALUES (${serial}, 1, 1, 0, 0, 0, 0, 1, '{}', '{}', '[]')`);
		run("INSERT INTO changes (serial, fetched_at, computed_at, tlds, " +
		    "changed, apex, added, removed, rrsig_added, rrsig_removed, " +
		    "nsec_added, nsec_removed, summary, events, compliance) " +
		    `VALUES (${serial}, ${now}, ${now}, 1, 0, 0, 0, 0, 0, 0, ` +
		    "0, 0, '', 0, 0)");
	};
	/* Whether it looked, and what it found. */
	const ask = async (): Promise<[number, number[]]> => {
		looks = 0;
		return [(await store.pending(10)).map((k) => k.serial)]
		    .map((s): [number, number[]] => [looks, s])[0];
	};
	const S = 2026122000;
	assert.deepEqual(await ask(), [1, []], "never looked");
	assert.deepEqual(await ask(), [0, []], "nothing has happened");
	file(S);
	assert.deepEqual(await ask(), [1, [S]], "one filed");
	assert.deepEqual(await ask(), [1, [S]], "and still to be worked out");
	done(S);
	assert.deepEqual(await ask(), [1, []]);
	assert.deepEqual(await ask(), [0, []]);
	for (const [what, sql] of [
	    ["its changes deleted by hand", "DELETE FROM changes"],
	    ["no compliance", "UPDATE changes SET compliance = NULL"],
	    ["no events", "UPDATE changes SET events = NULL"],
	    ["no keys", "UPDATE stats SET keys = NULL"],
	    ["no stats", "DELETE FROM stats"]]) {
		run(sql);
		assert.deepEqual(await ask(), [1, [S]], what);
		run("DELETE FROM changes");
		done(S);
		assert.deepEqual(await ask(), [1, []], what);
		assert.deepEqual(await ask(), [0, []], what);
	}
	run("INSERT INTO ns_due (serial, name) VALUES (2026122000, 'a'), " +
	    "(2026122000, 'b')");
	now += 1000;
	await store.recordDns("a", now, ["192.0.2.1"], "", true, S);
	assert.deepEqual(await ask(), [0, []], "one lookup to come");
	await store.recordDns("b", now, ["192.0.2.2"], "", true, S);
	assert.deepEqual(await ask(), [1, [S]], "looked up");
	run(`UPDATE changes SET computed_at = ${now}`);
	assert.deepEqual(await ask(), [1, []]);
	run("UPDATE sources SET usable = usable");
	assert.deepEqual(await ask(), [1, []], "a source changed");
	run("INSERT INTO sources (name, title, url, credit, usable, note) " +
	    "VALUES ('new', 'n', '', '', 1, '')");
	assert.deepEqual(await ask(), [1, []], "a source added");
	run("UPDATE revisions SET quarantined = 0");
	assert.deepEqual(await ask(), [1, []], "out of quarantine");
	now += 3_599_999;
	assert.deepEqual(await ask(), [0, []], "within the hour");
	now++;
	assert.deepEqual(await ask(), [1, []], "an hour on");
	/* Filed while it was looking: counted, and not missed. */
	file(S + 1);
	done(S + 1);
	const real = d.d1.prepare;
	d.d1.prepare = (q: string) => {
		if (/^UPDATE look/.test(q))
			file(S + 2);
		return real.call(d.d1, q);
	};
	assert.deepEqual(await ask(), [1, []]);
	d.d1.prepare = real;
	assert.deepEqual(await ask(), [1, [S + 2]]);
});
