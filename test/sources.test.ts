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


/* The sources of the archive, and their numbers. */

import assert from "node:assert/strict";
import { test } from "node:test";
import { densityText, heldText, sourceStats } from "../src/sources.ts";
import { archivePage, archiveText, MOVED } from "../src/page.ts";
import { coverage } from "../src/coverage.ts";

const page = (list: ReturnType<typeof sourceStats>) => archivePage({
    revisions: [], count: 0, servers: [], problems: [], changes: new Map(),
    coverage: coverage([], 0), size: [], signing: [], keys: [],
    sources: list, events: [], now: 0 });
const text = (list: ReturnType<typeof sourceStats>) => archiveText({
    revisions: [], count: 0, servers: [], problems: [], changes: new Map(),
    coverage: coverage([], 0), size: [], signing: [], keys: [],
    sources: list, events: [], now: 0 });

const SOURCES = [
	{ name: "rootchanges", title: "rootchanges", url: "https://r.example/",
	    credit: "Ours.", terms: "Ours to give.", derived: 1 },
	{ name: "saveroot", title: "saveroot", url: "https://s.example/",
	    credit: "Someone's <archive> & more.", terms: "Not <known>.",
	    derived: 0 },
];
const h = (origin: string, date: number, n: number, first = date * 100,
    last = first + n - 1) => ({ origin, date, n, first, last });

test("Each source's zones, span, days held and gaps", () => {
	const s = sourceStats(SOURCES, [
		h("saveroot", 20140305, 1, 2014030501),
		h("saveroot", 20140306, 2),
		/* 2014-03-07 and 08 missing: one gap of two days */
		h("saveroot", 20140309, 2),
		/* 10 missing: a gap of one day */
		h("saveroot", 20140311, 1),
		h("saveroot", 99999999, 1),	/* not a date */
		h("other", 20140312, 5),	/* not a source listed */
	]);
	assert.deepEqual(s[1], { ...SOURCES[1], zones: 7,
	    earliest: 2014030501, latest: 9999999900, span: 7, days: 4,
	    gaps: 2, longest: 2 });
	assert.deepEqual(s[0], { ...SOURCES[0], zones: 0, earliest: null,
	    latest: null, span: 0, days: 0, gaps: 0, longest: 0 });
	assert.equal(heldText(s[0]), "nothing held yet");
	assert.equal(densityText(s[0]), "no dated serials");
	assert.equal(heldText(s[1]), "7 zones, 2014030501 to 9999999900");
	assert.equal(densityText(s[1]),
	    "4 of 7 days (57.1%), 2 gaps, the longest 2 days");
	const one = sourceStats(SOURCES.slice(0, 1),
	    [h("rootchanges", 20261219, 1, 2026121900)])[0];
	assert.equal(heldText(one), "1 zone, 2026121900 to 2026121900");
	assert.equal(densityText(one), "1 of 1 day (100.0%), no gaps");
	const many = sourceStats(SOURCES.slice(0, 1), [h("rootchanges",
	    20100101, 1), h("rootchanges", 20130101, 1)])[0];
	assert.equal(densityText(many),
	    "2 of 1,097 days (0.2%), 1 gap, the longest 1,095 days");
});

test("The archive credits each source, escaped", () => {
	const s = sourceStats(SOURCES, [h("saveroot", 20140305, 1)]);
	const p = page(s);
	assert.match(p, /<tr><td><a href="https:\/\/s\.example\/">saveroot<\/a><\/td><td>1 zone, 2014030500 to 2014030500<\/td><td>1 of 1 day \(100\.0%\), no gaps<\/td><\/tr>/);
	assert.match(p, /<h3>saveroot<\/h3>\n<p>Someone's &lt;archive&gt; &amp; more\. <a href="https:\/\/s\.example\/">/);
	assert.doesNotMatch(p, /<script/);
	assert.match(page([]), /<h2 id="sources">Sources<\/h2>\n<p>[^<]*<\/p>\n<p>None yet\.<\/p>/);
	const t = text(s);
	assert.match(t, /\n\| saveroot \| https:\/\/s\.example\/ \| 1 zone, 2014030500 to 2014030500 \| 1 of 1 day \(100\.0%\), no gaps \|\n/);
	assert.match(t, /\n### saveroot\n\nSomeone's <archive> & more\.\n\n/);
});

test("The archive gives each source's terms, and whether they allow derived data",
    () => {
	const s = sourceStats(SOURCES, []);
	const p = page(s);
	assert.match(p, /<p>Terms: Ours to give\. Its terms allow derived datasets: where it holds a revision's records, they may be downloaded here\.<\/p>/);
	assert.match(p, /<p>Terms: Not &lt;known&gt;\. Nothing derived from it is offered for download here, until its terms are known to allow it; it still counts towards confidence\.<\/p>/);
	const t = text(s);
	assert.match(t, /\nTerms: Ours to give\. Its terms allow derived datasets: /);
	assert.match(t, /\nTerms: Not <known>\. Nothing derived from it is offered /);
});

test("The old sources page sends people to the archive", () => {
	assert.equal(MOVED["/sources"], "/archive#sources");
	assert.equal(MOVED["/sources.txt"], "/archive.txt");
	assert.match(page([]), /<h2 id="sources">/);
});
