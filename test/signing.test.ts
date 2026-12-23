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

/* DNSSEC in the root, day by day, and its charts. */

import assert from "node:assert/strict";
import { test } from "node:test";
import { mixChart, mixRows, mixText, percent, seen, shareChart, shareText,
    signPoints, signSentence, slotOf } from "../src/signing.ts";
import { historyPage, signPage, signTextPage, todayPage, todayText }
    from "../src/page.ts";
import { coverage } from "../src/coverage.ts";

const row = (serial: number, signed: number, algorithms: object | string,
    digests: object | string = { 2: signed }, tlds = 1435) => ({
	serial, tlds, signed,
	algorithms: typeof algorithms === "string" ? algorithms :
	    JSON.stringify(algorithms),
	digests: typeof digests === "string" ? digests :
	    JSON.stringify(digests),
});

test("Rows become a point a day, and bad mixes read as nothing", () => {
	const p = signPoints([
		row(2026121800, 1, { 8: 1 }),
		row(2026121900, 2, "not json"),
		row(2026121901, 3, { 8: 2, 13: 1, x: 4, 5: -1, 7: 1.5, 10: 0 }),
		row(42, 4, { 8: 4 }),
		row(2026122000, 5, [8, 13], "null"),
	]);
	assert.deepEqual(p.map((x) => [x.serial, x.signed]), [
		[2026121800, 1], [2026121901, 3], [2026122000, 5]]);
	assert.deepEqual(p[1].algorithms, { 8: 2, 13: 1 });
	assert.deepEqual(p[2].algorithms, {});
	assert.deepEqual(p[2].digests, {});
});

test("Each algorithm and digest type keeps its colour", () => {
	assert.equal(slotOf("algorithms", 8), "s1");
	assert.equal(slotOf("algorithms", 13), "s2");
	assert.equal(slotOf("algorithms", 16), "s8");
	assert.equal(slotOf("algorithms", 12), "other");
	assert.equal(slotOf("digests", 2), "s1");
	assert.equal(slotOf("digests", 1), "s2");
	assert.equal(slotOf("digests", 3), "s4");
	assert.equal(slotOf("digests", 99), "other");
	const p = signPoints([row(2026121800, 3, { 12: 1, 13: 1 }),
	    row(2026121900, 3, { 8: 1, 3: 1 })]);
	assert.deepEqual(seen(p, "algorithms"), [8, 13, 3, 12]);
});

test("The numbers as words", () => {
	const [p] = signPoints([row(2026121900, 1370,
	    { 8: 1034, 13: 320, 15: 16 }, { 2: 1360, 1: 12, 4: 3 })]);
	assert.equal(percent(1370, 1435), "95.5%");
	assert.equal(percent(0, 0), "0%");
	assert.equal(shareText(p), "1,370 of 1,435 TLDs have a DS (95.5%)");
	assert.equal(mixText(p, "algorithms"),
	    "RSASHA256 1,034, ECDSAP256SHA256 320, ED25519 16");
	assert.equal(mixText(p, "digests"), "SHA-256 1,360, SHA-1 12, SHA-384 3");
	assert.equal(signSentence([p]), "In 2026121900, 1,370 of 1,435 TLDs " +
	    "have a DS (95.5%).");
	assert.deepEqual(mixRows(p, "algorithms"), [
		{ number: 8, name: "RSASHA256", tlds: 1034, share: "75.5%" },
		{ number: 13, name: "ECDSAP256SHA256", tlds: 320, share: "23.4%" },
		{ number: 15, name: "ED25519", tlds: 16, share: "1.2%" },
	]);
	assert.equal(signSentence([]), "Nothing worked out yet.");
	const [one] = signPoints([row(1999010100, 1, { 5: 1, 3: 1 }, {}, 250)]);
	assert.equal(shareText(one), "1 of 250 TLDs has a DS (0.4%)");
	assert.equal(mixText(one, "algorithms"), "DSA 1, RSASHA1 1",
	    "ties in number order");
	assert.equal(mixText(one, "digests"), "none");
	const [odd] = signPoints([row(2026121900, 2, { 99: 2 }, { 77: 2 })]);
	assert.equal(mixText(odd, "algorithms"), "algorithm 99 2",
	    "a number the registry lacks");
	assert.equal(mixText(odd, "digests"), "digest 77 2");
	assert.match(mixChart([odd], "algorithms"), />algorithm 99</);
});

test("The share chart is a step line over a light area", () => {
	assert.equal(shareChart([]), "");
	const s = shareChart(signPoints([row(2026121800, 1, { 8: 1 }, { 2: 1 }, 4),
	    row(2026121900, 2, { 8: 2 }, { 2: 2 }, 4)]));
	assert.match(s, /^<svg class="chart share" /);
	assert.match(s, />100%<\/text>/);
	assert.match(s, />25%<\/text>/);
	/* 25% then 50%, each for its day: y runs 108 (0%) to 8 (100%). */
	assert.match(s, /<path d="M44,83H344V58H644" class="line s1"\/>/);
	assert.match(s, /<path d="M44,83H344V58H644V108H44Z" class="s1 area"\/>/);
	assert.match(s, /<title>2026-12-19 \(2026121900\): 2 of 4 TLDs have a DS \(50\.0%\)<\/title>/);
	assert.doesNotMatch(s, /class="name"/, "one line needs no names");
});

test("The mix charts draw a line for each, named at the right", () => {
	assert.equal(mixChart([], "algorithms"), "");
	assert.equal(mixChart(signPoints([row(2026121900, 0, {})]),
	    "algorithms"), "", "nothing signed, nothing drawn");
	const pts = signPoints([row(2026121800, 3, { 8: 2, 12: 1 }),
	    row(2026121900, 3, { 8: 1, 13: 2 })]);
	const s = mixChart(pts, "algorithms");
	assert.match(s, /^<svg class="chart algorithms" /);
	const lines = [...s.matchAll(/<path d="([^"]+)" class="line ([a-z0-9]+)"><title>([^<]+)<\/title>/g)]
	    .map((m) => [m[3], m[2]]);
	assert.deepEqual(lines, [["RSASHA256", "s1"],
	    ["ECDSAP256SHA256", "s2"], ["ECC-GOST", "other"]]);
	const names = [...s.matchAll(/class="([a-z0-9]+)"\/><text [^>]*class="name">([^<]+)</g)]
	    .map((m) => [m[1], m[2]]);
	assert.deepEqual(names.sort(), [["other", "0 ECC-GOST"],
	    ["s1", "1 RSASHA256"], ["s2", "2 ECDSAP256SHA256"]]);
	/* Each name by its line's end: 2 highest, 0 lowest. */
	const at = Object.fromEntries([...s.matchAll(/<text x="[0-9.]+" y="([0-9.]+)" class="name">([^<]+)</g)]
	    .map((m) => [m[2], Number(m[1])]));
	assert.ok(at["2 ECDSAP256SHA256"] < at["1 RSASHA256"]);
	assert.ok(at["1 RSASHA256"] < at["0 ECC-GOST"]);
	assert.equal(at["0 ECC-GOST"], 172, "at nought, which is y 168");
	assert.match(s, /<title>2026-12-18 \(2026121800\): RSASHA256 2, ECC-GOST 1<\/title>/);
	const d = mixChart(pts, "digests");
	assert.match(d, /class="line s1"><title>SHA-256<\/title>/);
});

test("The table has a column for every algorithm and digest type seen", () => {
	const t = signTextPage(signPoints([row(2026121800, 3, { 8: 2, 12: 1 }),
	    row(2026121900, 3, { 8: 1, 13: 2 }, { 2: 3, 1: 1 })]));
	assert.match(t, /\n\| Day \| Serial \| TLDs \| With a DS \| RSASHA256 \(8\) \| ECDSAP256SHA256 \(13\) \| ECC-GOST \(12\) \| SHA-256 \(2\) \| SHA-1 \(1\) \|\n/);
	assert.match(t, /\n\| 2026-12-18 \| 2026121800 \| 1435 \| 3 \| 2 \| 0 \| 1 \| 3 \| 0 \|\n/);
	assert.match(t, /\nNewest: 3 of 1,435 TLDs have a DS \(0\.2%\)\.\n\nAnalysis and visualisations © .*\n$/);
	const none = signTextPage([]);
	assert.match(none, /\n\| Day \| Serial \| TLDs \| With a DS \|\n\| --- \| --- \| --- \| --- \|\n\nNothing worked out yet\.\n\nAnalysis and visualisations/);
	const h = signPage(signPoints([row(2026121800, 3, { 8: 2, 12: 1 }),
	    row(2026121900, 3, { 8: 1, 13: 2 }, { 2: 3, 1: 1 })]));
	assert.match(h, /<th>ECC-GOST \(12\)<\/th>/);
	assert.match(h, /<p>Newest: 3 of 1,435 TLDs have a DS \(0\.2%\)\.<\/p>/);
	assert.ok(h.indexOf("2026-12-19") < h.indexOf("2026-12-18"),
	    "newest first");
	assert.equal(signPage([]).split("Nothing worked out yet").length, 2);
	assert.doesNotMatch(signPage([]), /<table>/);
});

test("The newest mixes are tables, on the page and for robots", () => {
	const pts = signPoints([row(2026121900, 3, { 8: 2, 13: 1, 15: 1 },
	    { 2: 3 })]);
	const d = { revisions: [], count: 0, servers: [], problems: [],
	    changes: new Map(), coverage: coverage([], 0), size: [],
	    signing: pts, keys: [], events: [], said: new Map(),
	    compliance: null, now: 0 };
	const html = todayPage(d);
	assert.match(html, /<h3>Algorithms<\/h3>\n<table class="mix">\n<tr><th>Algorithm<\/th><th class="num">Number<\/th><th class="num">TLDs with a DS<\/th><th class="num">Share<\/th><\/tr>\n<tr><td>RSASHA256<\/td><td class="num">8<\/td><td class="num">2<\/td><td class="num">66.7%<\/td><\/tr>\n<tr><td>ECDSAP256SHA256<\/td>/);
	assert.match(html, /<h3>Digest types<\/h3>\n<table class="mix">\n<tr><th>Digest type<\/th>.*\n<tr><td>SHA-256<\/td><td class="num">2<\/td><td class="num">3<\/td><td class="num">100\.0%<\/td><\/tr>\n<\/table>/);
	const text = todayText(d);
	assert.match(text, /\n## DNSSEC\n\nIn 2026121900, 3 of 1,435 TLDs have a DS \(0\.2%\)\.\n\n\| Algorithm \| Number \| TLDs with a DS \| Share \|\n\| --- \| --- \| --- \| --- \|\n\| RSASHA256 \| 8 \| 2 \| 66\.7% \|\n/);
	assert.match(text, /\| Digest type \| Number \| TLDs with a DS \| Share \|\n\| --- \| --- \| --- \| --- \|\n\| SHA-256 \| 2 \| 3 \| 100\.0% \|\n\n/);
	const none = signPoints([row(2026121900, 0, {}, {})]);
	assert.match(todayPage({ ...d, signing: none }),
	    /<tr><td>None<\/td><td><\/td><td><\/td><td><\/td><\/tr>/);
	assert.match(todayText({ ...d, signing: none }), /\| none \| {2}\| {2}\| {2}\|/);
	assert.doesNotMatch(todayPage({ ...d, signing: [] }), /class="mix"/);
});

test("The DNSSEC charts show days with no revision as gaps", () => {
	const pts = signPoints([row(2026121000, 2, { 8: 2 }),
	    row(2026121300, 3, { 8: 3 })]);
	for (const c of [shareChart(pts), mixChart(pts, "algorithms"),
	    mixChart(pts, "digests")])
		assert.match(c, /class="gap"><title>No DNSSEC held from 2026-12-11 to 2026-12-12<\/title>/);
});

test("Each algorithm's line runs only from its first TLD to its last", () => {
	const c = mixChart(signPoints([row(2026121000, 0, {}),
	    row(2026121100, 2, { 8: 2 }), row(2026121200, 3, { 8: 3, 13: 1 }),
	    row(2026121300, 1, { 13: 1 })]), "algorithms");
	const d = Object.fromEntries([...c.matchAll(/<path d="([^"]*)" class="line (s[0-9])"><title>([^<]*)</g)]
	    .map((m) => [m[3], m[1]]));
	/*
	 * The day with no DS is left out: three days over 600 pixels from
	 * 44, 200 a day; y runs 168 (0) up.
	 */
	assert.match(d.RSASHA256, /^M44,[0-9.]+H244V[0-9.]+H444V168$/);
	assert.match(d.ECDSAP256SHA256, /^M244,[0-9.]+H444V[0-9.]+H644$/);
	assert.doesNotMatch(c, /M44,168H/);
});

test("A line starts afresh after a gap, not from the gap's edge", () => {
	const pts = signPoints([row(2026121000, 2, { 8: 2 }),
	    row(2026121100, 2, { 8: 2 }), row(2026121400, 3, { 8: 3 })]);
	/*
	 * Five days, 120 pixels each; the gap is 12 and 13 December. The
	 * line stops where it begins; the area runs on under the blanking.
	 */
	assert.match(mixChart(pts, "algorithms"),
	    /<path d="M44,[0-9.]+H164V[0-9.]+H284M524,[0-9.]+H644" class="line s1">/);
	assert.match(shareChart(pts),
	    /<path d="M44,[0-9.]+H164V[0-9.]+H284M524,[0-9.]+H644" class="line s1"\/>/);
	assert.match(shareChart(pts), /<path d="M44,[0-9.]+H164V[0-9.]+H524V[0-9.]+H644V108H44Z" class="s1 area"\/>/);
});

test("A thinned chart still breaks its lines at each gap", () => {
	const rows = [];
	for (let d = Date.UTC(2020, 0, 1); d < Date.UTC(2020, 0, 1) + 2000 *
	    86400000; d += 86400000) {
		const i = (d - Date.UTC(2020, 0, 1)) / 86400000;
		if ((i >= 500 && i < 510) || (i >= 1500 && i < 1510))
			continue;
		rows.push(row(Number(new Date(d).toISOString().slice(0, 10)
		    .replaceAll("-", "")) * 100, 2, { 8: 2 }));
	}
	const c = mixChart(signPoints(rows), "algorithms");
	const line = /<path d="([^"]*)" class="line s1">/.exec(c)![1];
	assert.equal(line.split("M").length - 1, 3);
	assert.equal(shareChart(signPoints(rows)).split('class="gap"').length - 1,
	    2);
});

test("A lone day before a gap keeps a pixel, and gaps keep the gridlines",
    () => {
	/*
	 * 2,000 days from 2020, a third of a pixel each, with ten missing
	 * after the thousandth: too short to break the axis for, so the
	 * day before them keeps a whole pixel.
	 */
	const rows = [];
	for (let i = 0; i < 2000; i++)
		if (i < 1000 || i >= 1010)
			rows.push(row(Number(new Date(Date.UTC(2020, 0, 1) + i *
			    86400000).toISOString().slice(0, 10).replaceAll("-", "")) *
			    100, 2, { 8: 2 }));
	const pts = signPoints(rows);
	const c = shareChart(pts);
	const line = /<path d="([^"]*)" class="line s1"\/>/.exec(c)![1];
	const rect = /<g class="gap"><title>[^<]*<\/title><rect x="([0-9.]+)"/.exec(c)!;
	/* Day 999 starts at 343.7; the line stops, and the gap starts, at 344.7. */
	assert.equal(rect[1], "344.7");
	assert.match(line, /H344\.7M/);
	assert.doesNotMatch(c, /class="brk"/);
	for (const chart of [c, mixChart(pts, "algorithms")]) {
		const gap = /<g class="gap">.*?<\/g>/.exec(chart)![0];
		assert.equal([...gap.matchAll(/class="grid"/g)].length,
		    [...chart.matchAll(/<line x1="44" x2="644" [^>]*class="grid"/g)]
		    .length);
	}
});

test("Days with no DNSSEC are gaps in its charts, not zeros", () => {
	/*
	 * Unsigned with no DS on the 10th, signed with none on the 11th,
	 * DS from the 12th, nothing at all on the 14th.
	 */
	const signedRoot = { ...row(2026121100, 0, {}, {}),
	    keys: JSON.stringify([{ tag: 20326, ksk: true }]) };
	const pts = signPoints([{ ...row(2026121000, 0, {}, {}), keys: "[]" },
	    signedRoot, row(2026121200, 2, { 8: 2 }, { 2: 2 }),
	    row(2026121300, 3, { 8: 3 }, { 2: 3 }),
	    { ...row(2026121400, 0, {}, {}), keys: "not JSON" },
	    row(2026121500, 3, { 8: 3 }, { 2: 3 })]);
	for (const c of [shareChart(pts), mixChart(pts, "algorithms"),
	    mixChart(pts, "digests")]) {
		assert.match(c, /2026-12-11 to 2026-12-15/,
		    "starts at the first signed root");
		assert.match(c, /class="gap"><title>No DNSSEC held for 2026-12-14<\/title>/);
		assert.doesNotMatch(c, /2026-12-10/);
	}
	assert.match(shareChart(pts), /2026-12-11 \(2026121100\): 0 of 1,435 TLDs have a DS/,
	    "a signed root with no DS is a zero");
	assert.equal(shareChart(signPoints([row(2026121000, 0, {})])), "",
	    "no DNSSEC at all, no chart");
	/* The tables for robots and people keep every day. */
	assert.match(signTextPage(pts), /\n\| 2026-12-10 \| 2026121000 \|/);
});

test("The history page says where the DNSSEC charts start", () => {
	const d = { revisions: [], count: 0, servers: [], problems: [],
	    changes: new Map(), coverage: coverage([], 0), size: [],
	    signing: signPoints([row(2026121900, 3, { 8: 3 })]), keys: [],
	    events: [], said: new Map(), compliance: null, now: 0 };
	assert.match(historyPage(d), /The charts start on the first day the\nroot was signed or had a DS; days with neither are gaps\./);
});

test("An unsigned day between two with DNSSEC is a gap, not a zero", () => {
	const pts = signPoints([row(2026121000, 2, { 8: 2 }, { 2: 2 }),
	    { ...row(2026121100, 0, {}, {}), keys: "[]" },
	    row(2026121200, 2, { 8: 2 }, { 2: 2 })]);
	for (const c of [shareChart(pts), mixChart(pts, "algorithms"),
	    mixChart(pts, "digests")]) {
		assert.match(c, /class="gap"><title>No DNSSEC held for 2026-12-11<\/title>/);
		assert.doesNotMatch(c, /<title>2026-12-11 \(/);
	}
});
