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

/* Where the archive has gaps, and the strip that shows them. */

import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { test } from "node:test";
import { CloudStore } from "../src/store.ts";

/*
 * D1 is SQLite, so node:sqlite with the real migrations stands in for
 * it, through as much of D1's interface as the code under test uses.
 * node:sqlite needs no flag from Node.js 22.13.
 */
async function database(): Promise<any> {
	const { DatabaseSync } = await import("node:sqlite");
	const db = new DatabaseSync(":memory:");
	for (const f of readdirSync("migrations").sort())
		db.exec(readFileSync(`migrations/${f}`, "utf8"));
	const statement = (sql: string, args: unknown[]): any => ({
		bind: (...a: unknown[]) => statement(sql, a),
		all: async () => ({ results: db.prepare(sql).all(...args as []) }),
		first: async () => db.prepare(sql).get(...args as []) ?? null,
		run: async () => db.prepare(sql).run(...args as []),
	});
	return { db, d1: { prepare: (sql: string) => statement(sql, []) } };
}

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
	const store = new CloudStore(d.d1, {} as any);
	assert.deepEqual((await store.held()).map((h) => ({ ...h })), [
		{ date: 20261219, n: 2 }, { date: 20261221, n: 1 },
	]);
});
