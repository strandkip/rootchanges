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

/* IANA's root zone database: reading it, and asking for it daily. */

import assert from "node:assert/strict";
import { test } from "node:test";
import { IANA_DB, type IanaStore, ianaDbStep, parseTldDb, type TldDb }
    from "../src/ianadb.ts";
import { CloudStore } from "../src/store.ts";
import { database, MemoryBucket } from "./helpers.ts";

const DAY = 86_400_000;
const T = Date.UTC(2026, 11, 21, 12);

/* A file like IANA's, with n TLDs beyond the few named. */
function file(generated: string, n = 1000, more: object[] = []): string {
	const domains = [
		{ name: "com", status: "active", type: "generic", manager: {} },
		{ name: "yu", status: "retired", type: "country-code" },
		{ name: "example", status: "reserved", type: "special-use" },
		...more,
		...Array.from({ length: n }, (_, i) => ({ name: `t${i}`,
		    status: "active", type: "generic" })),
	];
	return JSON.stringify({ meta: { generated }, domains });
}

test("IANA's file is read for names, statuses and types alone", () => {
	const db = parseTldDb(JSON.parse(file("2026-12-18T22:49:02+00:00")));
	assert.equal(db.generated, Date.UTC(2026, 11, 18, 22, 49, 2));
	assert.equal(db.tlds.length, 1003);
	assert.deepEqual(db.tlds[1], { name: "yu", status: "retired",
	    type: "country-code" });
});

test("Anything odd in IANA's file refuses all of it", () => {
	for (const [bad, why] of [
		[file("not a date"), "no date"],
		[file("2026-12-18T00:00:00Z", 10), "too few"],
		[file("2026-12-18T00:00:00Z", 1000, [{ name: "Com",
		    status: "active", type: "generic" }]), "upper case"],
		[file("2026-12-18T00:00:00Z", 1000, [{ name: "com.",
		    status: "active", type: "generic" }]), "a dot"],
		[file("2026-12-18T00:00:00Z", 1000, [{ name: "com",
		    status: "active", type: "generic" }]), "twice"],
		[file("2026-12-18T00:00:00Z", 1000, [{ name: "x",
		    status: 1, type: "generic" }]), "a status that is no word"],
		[file("2026-12-18T00:00:00Z", 1000, [{ name: "x",
		    status: "withheld", type: "generic" }]), "a status unknown"],
		[JSON.stringify({ meta: {}, domains: [] }), "empty"],
	] as const)
		assert.throws(() => parseTldDb(JSON.parse(bad)), /./, why);
});

class Fake implements IanaStore {
	asked: [number, string | null][] = [];
	saved: TldDb[] = [];
	problems: string[] = [];
	async ianaAskedAt(): Promise<number | null> {
		return this.asked.at(-1)?.[0] ?? null;
	}
	async noteIanaAsked(at: number, error: string | null): Promise<void> {
		this.asked.push([at, error]);
	}
	async ianaDb(): Promise<TldDb | null> {
		return this.saved.at(-1) ?? null;
	}
	async saveIanaDb(db: TldDb): Promise<void> {
		this.saved.push(db);
	}
	async problem(_at: number, text: string): Promise<void> {
		this.problems.push(text);
	}
}

test("IANA's database is asked for once a day, and kept when new",
    async () => {
	const store = new Fake();
	const urls: string[] = [];
	let body = file("2026-12-18T22:49:02Z");
	const get = async (u: string) => {
		urls.push(u);
		return new Response(body);
	};
	const run = async (at: number) => {
		const step = ianaDbStep(store, get, at);
		while (await step())
			continue;
	};
	await run(T);
	assert.deepEqual(urls, [IANA_DB]);
	assert.equal(store.saved.length, 1);
	assert.deepEqual(store.asked, [[T, "no answer yet"], [T, null]]);
	await run(T + DAY - 1);
	assert.equal(urls.length, 1, "not again within a day");
	await run(T + DAY);
	assert.equal(urls.length, 2);
	assert.equal(store.saved.length, 1, "the same version is not kept twice");
	body = file("2026-12-21T22:49:02Z");
	await run(T + 2 * DAY);
	assert.equal(store.saved.length, 2);
	/* A failure is noted, and waits a day like a success. */
	body = "{";
	await run(T + 3 * DAY);
	assert.deepEqual(store.asked.at(-1), [T + 3 * DAY, "not JSON"]);
	assert.match(store.problems[0], /^could not read IANA's root zone /);
	await run(T + 3 * DAY + 1);
	assert.equal(urls.length, 4);
	const refused = ianaDbStep(store, async () => new Response("", {
	    status: 503 }), T + 5 * DAY);
	await refused();
	assert.deepEqual(store.asked.at(-1), [T + 5 * DAY, "HTTP 503"]);
});

test("A new version replaces the TLDs and has recent revisions checked " +
    "again", async (t) => {
	let d;
	try {
		d = await database();
	} catch {
		t.skip("node:sqlite needs Node.js 22.13 or later");
		return;
	}
	const done = d.db.prepare("INSERT INTO changes (serial, previous, " +
	    "fetched_at, computed_at, tlds, changed, apex, added, removed, " +
	    "rrsig_added, rrsig_removed, nsec_added, nsec_removed, summary, " +
	    "error, events, compliance) VALUES (?, NULL, ?, 0, 0, 0, 0, 0, 0, " +
	    "0, 0, 0, 0, '', NULL, 0, ?)");
	const g1 = Date.UTC(2026, 11, 18), g2 = Date.UTC(2026, 11, 20);
	done.run(2026121700, g1 - DAY, 14);
	done.run(2026121900, g1 + DAY, 14);
	done.run(2026122100, g2 + DAY, 14);
	done.run(2026122000, g2, 0);
	const bucket = new MemoryBucket();
	const store = new CloudStore(d.d1, bucket as any);
	const left = () => d.db.prepare("SELECT serial FROM changes WHERE " +
	    "compliance IS NOT NULL ORDER BY serial").all().map((r: any) =>
	    r.serial);
	assert.equal(await store.ianaDb(), null);
	assert.equal(await store.ianaAskedAt(), null);
	await store.noteIanaAsked(T, null);
	await store.noteIanaAsked(T + 1, "HTTP 503");
	assert.equal(await store.ianaAskedAt(), T + 1);
	const one: TldDb = { generated: g1, tlds: [{ name: "com",
	    status: "active", type: "generic" }, { name: "example",
	    status: "reserved", type: "special-use" }] };
	await store.saveIanaDb(one, new TextEncoder().encode("{}"), T);
	assert.deepEqual(left(), [2026122000], "the first: all again");
	assert.deepEqual(await store.ianaDb(), one);
	assert.deepEqual([...bucket.objects.keys()],
	    ["references/iana/tlds-20261218T000000Z.json.gz"]);
	d.db.prepare("UPDATE changes SET compliance = 14 WHERE serial != " +
	    "2026122000").run();
	const two: TldDb = { generated: g2, tlds: [{ name: "com",
	    status: "active", type: "generic" }] };
	await store.saveIanaDb(two, new TextEncoder().encode("{}"), T);
	assert.deepEqual(left(), [2026121700, 2026122000],
	    "from the last version's date on");
	assert.deepEqual(JSON.parse(JSON.stringify(await new CloudStore(d.d1,
	    bucket as any).ianaDb())), two, "the old TLDs gone");
});
