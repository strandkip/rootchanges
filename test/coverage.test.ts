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
import { coverage, coverageText, dayOf, DAY_MS, fillingText, isoDay,
    type Held, needText, NORMAL_SERIAL_SQL, normalSerial, strip, yearBars,
    yearLabel }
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
	/* Before 1999, YYYYMMDD with no counter (Joe, 23 December 2026). */
	assert.equal(dayOf(19930311), day("1993-03-11"));
	assert.equal(dayOf(19940810), day("1994-08-10"));
	assert.equal(dayOf(19941310), null);
	assert.equal(dayOf(1993031), null, "seven digits");
	assert.equal(dayOf(199303111), null, "nine digits");
	/* As the SOAs of 1993 and 1994 have them: YYMMDD. */
	assert.equal(dayOf(930311), day("1993-03-11"));
	assert.equal(dayOf(940810), day("1994-08-10"));
	assert.equal(dayOf(941310), null);
	assert.equal(isoDay(day("1999-03-04")), "1999-03-04");
});

test("A serial's normal form: YYYYMMDDNN as it is, YYYYMMDD as YYYYMMDD99", () => {
	assert.equal(normalSerial(2026122203), 2026122203);
	assert.equal(normalSerial(19930311), 1993031199);
	assert.equal(normalSerial(1993031), null, "seven digits");
	assert.equal(normalSerial(199303111), null, "nine digits");
	assert.equal(normalSerial(42), null);
	assert.equal(normalSerial(1.5), null);
	assert.equal(normalSerial(null), null);
	assert.ok(normalSerial(19940810)! < normalSerial(1999053100)!,
	    "in the order published");
	assert.equal(normalSerial(930311), 1993031199, "YYMMDD");
	assert.equal(normalSerial(991231), 1999123199);
	assert.equal(normalSerial(800101), 1980010199);
	assert.equal(normalSerial(800100), null, "before 1980");
	assert.equal(normalSerial(1000000), null, "seven digits");
	assert.ok(normalSerial(940810)! < normalSerial(1999053100)!);
});

test("NORMAL_SERIAL_SQL agrees with normalSerial", async (t) => {
	let sqlite;
	try {
		sqlite = await import("node:sqlite");
	} catch {
		t.skip("needs node:sqlite");
		return;
	}
	const db = new sqlite.DatabaseSync(":memory:");
	const q = db.prepare(`SELECT ${NORMAL_SERIAL_SQL} AS n FROM ` +
	    "(SELECT ? AS serial)");
	for (const s of [930311, 940810, 800100, 800101, 999999, 1000000,
	    19930311, 1993031, 199303111, 1999053100, 2026122203, 42, 0])
		assert.equal((q.get(s) as any).n, normalSerial(s), String(s));
});

test("A day of 1993, from a YYYYMMDD serial, is held on its date", () => {
	const c = coverage([{ date: 19930311, n: 1 }, { date: 20261219, n: 1 },
	    { date: null, n: 2 }], NOON("2026-12-19"));
	assert.equal(c.first, day("1993-03-11"));
	assert.equal(c.held, 2);
	assert.equal(c.undated, 2, "serials that are not dates");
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
	const c = coverage([{ date: 20241230, n: 2, low: 4 },
	    { date: 20260102, n: 1, low: 5 }], NOON("2026-01-03"));
	const s = strip(c);
	assert.match(s, /^<svg class="strip" viewBox="0 0 776 76" /);
	assert.match(s, />2024<\/text>[\s\S]*>2025<\/text>[\s\S]*>2026<\/text>/);
	const rects = [...s.matchAll(/<rect x="(\d+)" y="(\d+)" width="(\d+)" height="14" class="(\w+)"><title>([^<]*)<\/title>/g)]
	    .map((m) => [Number(m[1]), Number(m[2]), Number(m[3]), m[4], m[5]]);
	assert.deepEqual(rects, [
		[44 + 364 * 2, 16, 2, "h2", "2024-12-30 (1 day): 2 revisions a day, confidence 4"],
		[44 + 365 * 2, 16, 2, "gap", "2024-12-31 (1 day): not held"],
		[44, 36, 365 * 2, "gap", "2025-01-01 to 2025-12-31 (365 days): not held"],
		[44, 56, 2, "gap", "2026-01-01 (1 day): not held"],
		[46, 56, 2, "h3", "2026-01-02 (1 day): 1 revision a day, confidence 5"],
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

test("The strip is shaded by each day's lowest confidence", () => {
	const c = coverage([{ date: 20261210, n: 1, low: 1 },
	    { date: 20261211, n: 1, low: 4 }, { date: 20261212, n: 1, low: 5 },
	    { date: 20261213, n: 1, low: 5 }], NOON("2026-12-13"));
	assert.deepEqual(c.runs.map((r) => [r.conf, r.to - r.from + 1]),
	    [[1, 1], [4, 1], [5, 2]], "the same count, split by confidence");
	const cls = [...strip(c).matchAll(/class="(h[123])"/g)].map((m) => m[1]);
	assert.deepEqual(cls, ["h1", "h2", "h3"]);
});

test("Another source helps most where days are missing, then single", () => {
	/*
	 * 2001: one day from one source, the rest missing. 2002: every day
	 * held, one source each. 2003: all from two. 2004 has ZONEMD.
	 */
	const held: Held[] = [];
	const add = (y: number, m: number, d: number, sources: number,
	    best = 4) => held.push({ date: y * 10000 + m * 100 + d, n: 1,
	    sources, best, low: best });
	add(2001, 12, 31, 1);
	for (let t = Date.UTC(2002, 0, 1); t < Date.UTC(2004, 0, 1); t += DAY_MS) {
		const d = new Date(t);
		add(d.getUTCFullYear(), d.getUTCMonth() + 1, d.getUTCDate(),
		    d.getUTCFullYear() === 2002 ? 1 : 2);
	}
	add(2004, 1, 1, 1, 5);
	add(2004, 1, 2, 1, 4);
	const c = coverage(held, NOON("2004-01-02"));
	assert.equal(c.zonemd, day("2004-01-01"));
	assert.deepEqual(c.need.map((y) => [y.year, y.days, y.missing, y.one,
	    y.more]), [[2001, 1, 0, 1, 0], [2002, 365, 0, 365, 0],
	    [2003, 365, 0, 0, 365]], "nothing after ZONEMD begins");
	assert.match(needText(c), /^Before 2004-01-01, the first day held whose ZONEMD checks, confidence comes from sources that agree\. Another source would help most in 2002 \(0 days not held, 365 from one source\), 2001 \(0 days not held, 1 from one source\)\.$/);
	const gappy = coverage([{ date: 20010101, n: 1, sources: 2 },
	    { date: 20010110, n: 1, sources: 1 }, { date: 20020101, n: 1,
	    sources: 1 }, { date: 20020102, n: 1, sources: 1 },
	    { date: 20020103, n: 1, sources: 2 }],
	    NOON("2002-01-03"));
	assert.equal(gappy.zonemd, null);
	assert.match(needText(gappy), /^Every day held so far is before .*help most in 2001 \(363 days not held, 1 from one source\), 2002 \(0 days not held, 2 from one source\)\.$/);
	const page = coveragePage(gappy), text = coverageTextPage(gappy);
	assert.match(page, /<h2>Where another source would help<\/h2>/);
	assert.match(page, /<tr><td>2001<\/td><td class="num">365<\/td><td class="num">363<\/td><td class="num">1<\/td><td class="num">1<\/td><\/tr>/);
	assert.match(text, /\n\| 2002 \(to 3 January\) \| 3 \| 0 \| 2 \| 1 \|\n/);
	assert.match(page, /<td>2002 \(to 3 January\)<\/td>/);
	assert.deepEqual(c.need.map(yearLabel), ["2001 (31 December only)",
	    "2002", "2003"]);
	const mid = coverage([{ date: 19990531, n: 1, sources: 1 }],
	    NOON("1999-06-02"));
	assert.deepEqual(mid.need.map(yearLabel), ["1999 (31 May to 2 June)"]);
	const late = coverage([{ date: 19990531, n: 1, sources: 1 }],
	    NOON("2000-01-01"));
	assert.deepEqual(late.need.map(yearLabel), ["1999 (from 31 May)",
	    "2000 (1 January only)"]);
	const done = coverage([{ date: 20010101, n: 1, sources: 2 }],
	    NOON("2001-01-01"));
	assert.match(needText(done), /Every day before it is held from two or more sources\.$/);
});

test("Sources filed in the last hour are named as being back-filled", () => {
	const c = coverage([{ date: 20050101, n: 1 }], NOON("2005-01-02"),
	    [{ source: "root-zone-history", zones: 240, first: 2005010100,
	    last: 2005030201 }]);
	const want = "Being back-filled now: root-zone-history, 240 zones in " +
	    "the last hour, serials 2005010100 to 2005030201.";
	assert.equal(fillingText(c), want);
	assert.ok(coveragePage(c).includes(`<p>${want}</p>`));
	assert.ok(coverageTextPage(c).includes(`\n${want}\n`));
	const none = coverage([{ date: 20050101, n: 1 }], NOON("2005-01-02"));
	assert.equal(fillingText(none), "");
	assert.doesNotMatch(coveragePage(none), /back-filled/);
});

test("The front page's years: a bar a year, its share of days held", () => {
	assert.equal(yearBars(coverage([], 0)), "", "nothing held, no bars");
	/* From the first day held to today, cut at the ends of years. */
	const c = coverage([{ date: 20241230, n: 1 }, { date: 20241231, n: 2 },
	    { date: 20260101, n: 1 }, { date: 20260102, n: 1 }],
	    Date.UTC(2026, 0, 3, 12));
	const b = yearBars(c);
	assert.match(b, /aria-label="Days held each year, 2024 to 2026"/);
	assert.deepEqual([...b.matchAll(/<title>([^<]*)<\/title>/g)]
	    .map((m) => m[1]), ["2024: 2 days held of 2",
	    "2025: 0 days held of 365", "2026: 2 days held of 3"]);
	/* Two days of three: two thirds of the 60 high, standing on the base. */
	assert.match(b, /<title>2026:[^]*?<rect x="517\.3" y="24" width="256\.7" height="40" class="h1"\/><\/g>/);
	assert.match(b, /<title>2025:[^<]*<\/title><rect [^>]*class="none"\/><\/g>/, "an empty year is its background alone");
	/* The ends are labelled; a fifth year near them is not. */
	assert.deepEqual([...b.matchAll(/class="tick">(\d+)</g)].map((m) => m[1]),
	    ["2024", "2026"]);
	const long = yearBars(coverage([{ date: 20090101, n: 1 }],
	    Date.UTC(2026, 11, 23)));
	assert.deepEqual([...long.matchAll(/class="tick">(\d+)</g)]
	    .map((m) => m[1]), ["2009", "2015", "2020", "2026"],
	    "2010 is too near 2009");
});
