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
import { test } from "node:test";
import { coverage, coverageText, dayOf, DAY_MS, isoDay, strip }
    from "../src/coverage.ts";
import { coveragePage, coverageTextPage, GAPS_LISTED } from "../src/page.ts";

const day = (s: string) => Date.parse(s + "T00:00:00Z") / DAY_MS;
const NOON = (s: string) => Date.parse(s + "T12:00:00Z");

test("A serial's day is its date, if it is one", () => {
	assert.equal(dayOf(2026121901), day("2026-12-19"));
	assert.equal(dayOf(2024022999), day("2024-02-29"));
	assert.equal(dayOf(2026022900), null);
	assert.equal(dayOf(2026130100), null);
	assert.equal(dayOf(2026120000), null);
	assert.equal(dayOf(1979123100), null);
	assert.equal(dayOf(1980010100), day("1980-01-01"));
	assert.equal(dayOf(42), null);
	assert.equal(dayOf(2999123100), day("2999-12-31"));
	assert.equal(dayOf(3000010100), null);
	assert.equal(isoDay(day("1999-03-04")), "1999-03-04");
});

test("Days held run together by how many revisions they have; gaps too", () => {
	const c = coverage([
		{ date: 20261210, n: 2 }, { date: 20261211, n: 2 },
		{ date: 20261212, n: 1 }, { date: 20261215, n: 2 },
		{ date: 20261216, n: 3 }, { date: 20261220, n: 1 },
		{ date: 4200, n: 5 },
	], NOON("2026-12-19"));
	assert.equal(c.first, day("2026-12-10"));
	assert.equal(c.last, day("2026-12-19"));
	assert.equal(c.held, 5);
	assert.equal(c.undated, 6);
	assert.deepEqual(c.runs.map((r) => [isoDay(r.from), isoDay(r.to), r.n]), [
		["2026-12-10", "2026-12-11", 2], ["2026-12-12", "2026-12-12", 1],
		["2026-12-13", "2026-12-14", 0], ["2026-12-15", "2026-12-15", 2],
		["2026-12-16", "2026-12-16", 3], ["2026-12-17", "2026-12-19", 0],
	]);
	assert.equal(c.gaps.length, 2);
	assert.equal(coverageText(c), "5 days held of the 10 days from " +
	    "2026-12-10 to 2026-12-19, with 10 revisions. 2 gaps; the longest " +
	    "is 2026-12-17 to 2026-12-19 (3 days). Not shown: 6 revisions " +
	    "whose serials are not dates up to today.");
	assert.equal(coverageText(coverage([], 0)), "Nothing held yet.");
	assert.equal(coverageText(coverage([{ date: 20261219, n: 1 }],
	    NOON("2026-12-19"))), "1 day held of the 1 day from 2026-12-19 " +
	    "to 2026-12-19, with 1 revision. No gaps.");
});

test("The strip has a row a year, and splits runs at the year's end", () => {
	const c = coverage([{ date: 20241230, n: 2 }, { date: 20260102, n: 1 }],
	    NOON("2026-01-03"));
	const s = strip(c);
	assert.match(s, /^<svg class="strip" viewBox="0 0 776 76" /);
	assert.match(s, />2024<\/text>[\s\S]*>2025<\/text>[\s\S]*>2026<\/text>/);
	const rects = [...s.matchAll(/<rect x="(\d+)" y="(\d+)" width="(\d+)" height="14" class="(\w+)"><title>([^<]*)<\/title>/g)]
	    .map((m) => [Number(m[1]), Number(m[2]), Number(m[3]), m[4], m[5]]);
	assert.deepEqual(rects, [
		[44 + 364 * 2, 16, 2, "h2", "2024-12-30 (1 day): 2 revisions a day"],
		[44 + 365 * 2, 16, 2, "gap", "2024-12-31 (1 day): not held"],
		[44, 36, 365 * 2, "gap", "2025-01-01 to 2025-12-31 (365 days): not held"],
		[44, 56, 2, "gap", "2026-01-01 (1 day): not held"],
		[46, 56, 2, "h1", "2026-01-02 (1 day): 1 revision a day"],
		[48, 56, 2, "gap", "2026-01-03 (1 day): not held"],
	]);
	assert.equal(strip(coverage([], 0)), "");
	assert.ok(!/<script/i.test(s));
});

test("The coverage page lists the gaps, and the text all of them", () => {
	const held = [];
	for (let i = 0; i <= GAPS_LISTED + 1; i++) {
		const d = new Date(Date.UTC(2020, 0, 1) + i * 2 * DAY_MS);
		held.push({ date: Number(d.toISOString().slice(0, 10)
		    .replace(/-/g, "")), n: 1 });
	}
	const c = coverage(held, Date.UTC(2020, 0, 1) + (GAPS_LISTED + 1) * 2 *
	    DAY_MS);
	assert.equal(c.gaps.length, GAPS_LISTED + 1);
	const p = coveragePage(c);
	assert.equal((p.match(/<li>/g) ?? []).length, GAPS_LISTED);
	assert.match(p, /And 1 more, the newest/);
	assert.match(p, /<li>2020-01-02 \(1 day\)<\/li>/);
	const t = coverageTextPage(c);
	assert.equal((t.match(/^- /gm) ?? []).length, GAPS_LISTED + 1);
	assert.match(coveragePage(coverage([], 0)), /<h2>Gaps<\/h2>\n<p>None.<\/p>/);
});
