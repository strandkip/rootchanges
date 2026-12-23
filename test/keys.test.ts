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

/* The root zone's own keys, and their chart. */

import assert from "node:assert/strict";
import { test } from "node:test";
import { keyChart, keyPoints, keySentence, keySpans, keyText, kskLegend,
    firstOfLast, lastDays, ZSK_HISTORY_DAYS }
    from "../src/keys.ts";
import { historyPage, historyText, keysPage, keysTextPage, type PageData } from
    "../src/page.ts";
import { coverage } from "../src/coverage.ts";
import { type ApexKey, apexKeys } from "../src/stats.ts";
import { svg, timeFrame } from "../src/chart.ts";
import { parseZone } from "../src/zone.ts";

const key = (tag: number, ksk: boolean, does = "", revoked = false,
    algorithm = 8, bits: number | null = 2048): ApexKey => ({ tag, ksk,
    revoked, algorithm, bits, signsKeys: does.includes("k"),
    signsZone: does.includes("z") });
const row = (serial: number, keys: ApexKey[] | string | null) => ({ serial,
    keys: Array.isArray(keys) ? JSON.stringify(keys) : keys });

/* A KSK roll, and a ZSK roll, in five revisions. */
const ROLL = keyPoints([
	row(2026101000, [key(20326, true, "k"), key(38696, true),
	    key(8763, false, "z")]),
	row(2026101100, [key(20326, true), key(38696, true, "k"),
	    key(8763, false, "z")]),
	row(2026101101, [key(20326, true), key(38696, true, "k"),
	    key(8763, false, "z"), key(1234, false)]),
	row(2026101300, [key(20326, true, "k", true), key(38696, true, "k"),
	    key(1234, false, "z")]),
	row(2026101400, [key(38696, true, "k"), key(1234, false, "z")]),
]);

test("Rows become points; rows without readable keys are left out", () => {
	const pts = keyPoints([row(2026101000, [key(1, true, "kz")]),
	    row(2026101001, null), row(2026101002, "{"),
	    row(2026101003, '[{"tag":1}]'), row(2026101004, "{}"),
	    row(12345, [key(2, true)]),
	    row(2026101005, [{ ...key(3, false), extra: 1 } as ApexKey])]);
	assert.deepEqual(pts.map((p) => p.serial), [2026101000, 2026101005]);
	assert.deepEqual(pts[1].keys, [key(3, false)], "nothing more is kept");
	assert.equal(pts[0].day, Date.UTC(2026, 9, 10) / 86400000);
	for (const bad of [{ ...key(1, true), tag: 65536 },
	    { ...key(1, true), algorithm: -1 }, { ...key(1, true), bits: "2048" },
	    { ...key(1, true), revoked: 1 }, { ...key(1, true), ksk: null },
	    { ...key(1, true), signsZone: "no" }])
		assert.deepEqual(keyPoints([row(2026101000, JSON.stringify([bad]))]),
		    [], JSON.stringify(bad));
});

test("Each key's runs of doing the same thing", () => {
	const s = keySpans(ROLL).map((s) => [s.key.tag, s.doing, s.from.serial,
	    s.to.serial, new Date(s.next * 86400000).toISOString().slice(0, 10),
	    s.current]);
	assert.deepEqual(s, [
		[20326, "signing the DNSKEY RRset", 2026101000, 2026101000,
		    "2026-10-11", false],
		[38696, "published, not signing", 2026101000, 2026101000,
		    "2026-10-11", false],
		[8763, "signing the zone", 2026101000, 2026101101, "2026-10-13",
		    false],
		[20326, "published, not signing", 2026101100, 2026101101,
		    "2026-10-13", false],
		[38696, "signing the DNSKEY RRset", 2026101100, 2026101400,
		    "2026-10-15", true],
		[1234, "published, not signing", 2026101101, 2026101101,
		    "2026-10-13", false],
		[20326, "revoked", 2026101300, 2026101300, "2026-10-14", false],
		[1234, "signing the zone", 2026101300, 2026101400, "2026-10-15",
		    true],
	]);
	assert.deepEqual(keySpans([]), []);
	/* A key twice in one revision, revoked and not, as apexKeys lists
	 * them: one key, the unrevoked, in the spans and the words alike. */
	const twice = keyPoints([row(2026101000, apexKeys(parseZone(
	    `.\t1\tIN\tDNSKEY\t385 3 8 AwEAAQ==\n` +
	    `.\t1\tIN\tDNSKEY\t257 3 8 AwEAAQ==\n`)))]);
	assert.deepEqual(twice[0].keys.map((k) => k.revoked), [false]);
	assert.deepEqual(keySpans(twice).map((s) => s.doing),
	    ["published, not signing"]);
	assert.match(keySentence(twice), /holds 1 key: KSK/);
});

test("The keys in words", () => {
	assert.equal(keyText(key(20326, true)), "KSK-2017 (20326, RSASHA256, " +
	    "2048 bits)");
	assert.equal(keyText(key(20326, true, "", false, 13)), "KSK 20326 " +
	    "(ECDSAP256SHA256, 2048 bits)", "named by algorithm and tag");
	assert.equal(keyText(key(20326, false)), "ZSK 20326 (RSASHA256, " +
	    "2048 bits)", "only KSKs are named");
	assert.equal(keyText(key(7, false, "", false, 13, null)),
	    "ZSK 7 (ECDSAP256SHA256)");
	assert.equal(keySentence(ROLL.slice(0, 1)), "In 2026101000, the root zone's " +
	    "DNSKEY RRset holds 3 keys: KSK-2017 (20326, RSASHA256, 2048 " +
	    "bits), signing the DNSKEY RRset; KSK-2024 (38696, RSASHA256, " +
	    "2048 bits), " +
	    "published, not signing; and ZSK 8763 (RSASHA256, 2048 bits), " +
	    "signing the zone.");
	assert.equal(keySentence(keyPoints([row(2010071500,
	    [key(19036, true, "kz", false, 8, 2048)])])), "In 2010071500, the " +
	    "root zone's DNSKEY RRset holds 1 key: KSK-2010 (19036, RSASHA256, " +
	    "2048 bits), signing the DNSKEY RRset and the zone.");
	assert.equal(keySentence(keyPoints([row(2026101000, [])])),
	    "In 2026101000, the root zone's DNSKEY RRset holds no keys.");
	assert.equal(keySentence([]), "Nothing worked out yet.");
	const r = keySentence(keyPoints([row(2026101000,
	    [key(5, true, "k", true)])]));
	assert.match(r, /KSK 5 \(RSASHA256, 2048 bits\), revoked\.$/);
	assert.equal(kskLegend(ROLL), "The root zone's KSKs are named, as IANA " +
	    "names them, by the year each was made: KSK-2017 has key tag " +
	    "20326 and KSK-2024 has key tag 38696.");
	assert.equal(kskLegend(keyPoints([row(2010071500, [key(19036, true)])])),
	    "The root zone's KSKs are named, as IANA names them, by the year each " +
	    "was made: KSK-2010 has key tag 19036.");
	assert.equal(kskLegend(keyPoints([row(2026101000, [key(5, true)])])), "");
});

test("The chart: a lane per KSK, a bar per run; no ZSKs", () => {
	assert.equal(keyChart([]), "");
	const c = keyChart(ROLL);
	const bars = [...c.matchAll(/<title>([^<]*)<\/title><rect x="([0-9.]+)" y="([0-9.]+)" width="([0-9.]+)" height="10" rx="2" class="([^"]*)"\/>/g)]
	    .map((m) => ({ t: m[1].replace(/ \([^)]*\)/, ""),
	    x: +m[2], y: +m[3], w: +m[4], cls: m[5] }));
	assert.equal(bars.length, 5);
	const by = (t: string) => bars.find((b) => b.t.startsWith(t))!;
	assert.ok(!bars.some((b) => b.t.startsWith("ZSK")), "no ZSKs");
	assert.doesNotMatch(c, /ZSK/);
	/* Two lanes, from 8 and 34; in each, a line for names, then bars. */
	assert.equal(by("KSK-2017, signing").y, 20);
	assert.equal(by("KSK-2024, published").y, 46);
	assert.equal(by("KSK-2017, revoked").y, 20, "same key, same lane");
	assert.equal(by("KSK-2017, signing").cls, "s2");
	assert.equal(by("KSK-2024, published").cls, "s2 pale");
	assert.equal(by("KSK-2017, revoked").cls, "s2 rev");
	/* Five days over 600 units: 120 a day. A bar followed by the same
	 * key's next one leaves a gap of 2; one that ends does not. */
	assert.equal(by("KSK-2017, signing").x, 44);
	assert.equal(by("KSK-2017, signing").w, 118);
	assert.equal(by("KSK-2017, revoked").w, 120, "it ends");
	assert.equal(by("KSK-2024, signing").w, 480, "to the end");
	assert.equal(by("KSK-2017, signing").t, "KSK-2017, signing the " +
	    "DNSKEY RRset: 2026-10-10 (2026101000) to 2026-10-10 (2026101000)");
	assert.match(c, />KSKs<\/text>/);
	assert.match(c, /class="s2"\/><text [^>]*class="name">KSK-2024 signing</);
	assert.doesNotMatch(c, /class="name">KSK-2017 /, "gone: not listed");
	/* Each key named once, above the start of its lane. */
	for (const [x, y, n] of [[44, 17, "KSK-2017"], [44, 43, "KSK-2024"]])
		assert.equal(c.split(`<text x="${x}" y="${y}" class="name">${n}` +
		    "</text>").length, 2, String(n));
	const p = keyChart(ROLL.slice(0, 1));
	assert.match(p, /class="s2 pale"\/><text [^>]*class="name">KSK-2024 published</);
	assert.match(c, /aria-label="The root zone's KSKs, 2026-10-10 to 2026-10-14; now KSK-2024, signing the DNSKEY RRset"/);
	/* A key that starts the day the last ended gets a lane of its own:
	 * no lane ever holds two keys. */
	const z = keyChart(keyPoints([row(2026101000, [key(1, true, "k")]),
	    row(2026101100, [key(2, true, "k")])]));
	assert.match(z, / y="20" width="300" height="10"/);
	assert.match(z, / x="344" y="46" width="300" height="10"/);
	assert.match(z, /<text x="44" y="17" class="name">KSK 1<\/text>/);
	assert.match(z, /<text x="344" y="43" class="name">KSK 2<\/text>/);
	/* A name that would run off the plot ends at its edge instead. */
	const late = keyChart(keyPoints([...Array.from({ length: 30 }, (_, i) =>
	    row(2026090100 + i * 100, [key(1, true, "k")])),
	    row(2026100100, [key(1, true, "k"), key(2, true)])]));
	assert.match(late, /<text x="644" y="43" class="name" text-anchor="end">KSK 2<\/text>/);
	/* At the edge: "KSK 2" wants 30 units. With 30 to spare it starts
	 * at its bar; with 20, it ends at the plot's edge. */
	const serial = (n: number) => +new Date(Date.UTC(2026, 7, 1 + n))
	    .toISOString().slice(0, 10).replace(/-/g, "") * 100;
	const edge = (left: number) => keyChart(keyPoints(Array.from(
	    { length: 60 }, (_, i) => row(serial(i), i < 60 - left ?
	    [key(1, true, "k")] : [key(1, true, "k"), key(2, true)]))));
	assert.match(edge(3), /<text x="614" y="43" class="name">KSK 2<\/text>/);
	assert.match(edge(2), /<text x="644" y="43" class="name" text-anchor="end">KSK 2<\/text>/);
	/* Only ZSKs: nothing to draw. */
	assert.equal(keyChart(keyPoints([row(2026101000, [key(1, false, "z")])])),
	    "");
});

test("The text page lists every run", () => {
	const t = keysTextPage(ROLL);
	assert.match(t, /\n\| Key \| Doing \| From \| Serial \| To \| Serial \|\n/);
	assert.match(t, /\n\| KSK-2017 \(20326, RSASHA256, 2048 bits\) \| revoked \| 2026-10-13 \| 2026101300 \| 2026-10-13 \| 2026101300 \|\n/);
	assert.match(t, /\nIn 2026101400, the root zone's DNSKEY RRset holds 2 keys: KSK-2024 .*\.\n\nAnalysis and visualisations © .*\n$/);
	assert.match(keysTextPage([]), /\|\n\nNothing worked out yet\.\n\nAnalysis and visualisations/);
	const h = keysPage(ROLL);
	assert.match(h, /<h1>The root zone's own keys<\/h1>/);
	assert.match(h, /<tr><td>KSK-2017 \(20326, RSASHA256, 2048 bits\)<\/td><td>revoked<\/td><td>2026-10-13<\/td><td class="num"><a href="\/2026101300">2026101300<\/a><\/td>/);
	assert.match(h, /<p>In 2026101400, the root zone's DNSKEY RRset holds 2 keys: KSK-2024 /);
	assert.ok(h.indexOf("2026-10-13") < h.lastIndexOf("2026-10-14"),
	    "oldest first");
	assert.match(keysPage([]), /<p>Nothing worked out yet\.<\/p>\n<footer>/);
	assert.equal(keysPage([]).split("Nothing worked out yet").length, 2);
});

test("Text in a chart's markup is escaped", () => {
	const f = timeFrame(0, 0, 10);
	assert.match(svg(f, "x", 'a"b<c&'), /aria-label="a&quot;b&lt;c&amp;"/);
});

test("The keys chart shows days with no revision as gaps", () => {
	const c = keyChart(keyPoints([row(2026101000, [key(1, true, "k")]),
	    row(2026101200, [key(1, true, "k")])]));
	assert.match(c, /class="gap"><title>No DNSSEC held for 2026-10-11<\/title>/);
});

test("The keys chart starts at the first signed root; unsigned days are gaps", () => {
	const c = keyChart(keyPoints([row(2026100800, []), row(2026100900, []),
	    row(2026101000, [key(1, true, "k")]), row(2026101100, []),
	    row(2026101200, [key(1, true, "k")])]));
	assert.match(c, /2026-10-10 to 2026-10-12/);
	assert.match(c, /class="gap"><title>No DNSSEC held for 2026-10-11<\/title>/);
	assert.doesNotMatch(c, /2026-10-0[89]/);
	assert.equal(keyChart(keyPoints([row(2026100800, [])])), "");
	/* The bar before the unsigned day ends where its gap begins. */
	const bar = /<rect x="([0-9.]+)" y="[0-9.]+" width="([0-9.]+)" height="[0-9.]+" rx="2"/.exec(c);
	const gap = /class="gap"><title>[^<]*<\/title><rect x="([0-9.]+)"/.exec(c);
	assert.ok(bar !== null && gap !== null);
	assert.ok(Math.abs(Number(bar[1]) + Number(bar[2]) - Number(gap[1])) < 0.11,
	    `bar ${bar[1]}+${bar[2]}, gap ${gap[1]}`);
});

test("The history page draws the last year's ZSKs", () => {
	/* A ZSK a quarter for two years, under one KSK. */
	const rows = [];
	for (let i = 0; i < 730; i++) {
		const d = new Date(Date.UTC(2025, 0, 1 + i)).toISOString()
		    .slice(0, 10).replace(/-/g, "");
		rows.push(row(Number(`${d}00`), [key(20326, true, "k"),
		    key(100 + Math.floor(i / 91), false, "z")]));
	}
	const points = keyPoints(rows);
	const year = lastDays(points, ZSK_HISTORY_DAYS);
	assert.equal(year.length, 365);
	assert.equal(year[0].serial, 2026010100);
	assert.deepEqual(lastDays([], 365), []);
	const d: PageData = { revisions: [], count: 0, servers: [],
	    problems: [], changes: new Map(), coverage: coverage([], 0),
	    size: [], signing: [], keys: points, events: [], said: new Map(),
	    compliance: null, now: 0 };
	const h = historyPage(d);
	assert.match(h, /<h3>ZSKs over the last year<\/h3>\n<svg class="chart keys"[^>]*aria-label="The root zone's ZSKs, 2026-01-01 to 2026-12-31;/);
	assert.match(h, /aria-label="The root zone's KSKs, 2025-01-01 to 2026-12-31;/);
	const zsks = h.slice(h.indexOf("ZSKs over the last year"));
	assert.doesNotMatch(zsks, /ZSK 103\b/, "rolled before the year");
	assert.match(zsks, /ZSK 104\b/);
	assert.match(zsks, /ZSK 108\b/);
	assert.match(historyText(d), /also draws the ZSKs over the last year/);
	/* 365 calendar days, the newest's among them. */
	const last = year[year.length - 1].day;
	assert.equal(last - year[0].day, ZSK_HISTORY_DAYS - 1);
});

test("The ZSK chart's year reads as a year, however little is held", () => {
	/* An old revision, then a gap of years, then our own few days. */
	const points = keyPoints([row(2024071300, [key(20326, true, "k"),
	    key(1, false, "z")]), ...[19, 20, 21, 22, 23].map((d) =>
	    row(Number(`202612${d}00`), [key(20326, true, "k"),
	    key(2, false, "z")]))]);
	const year = lastDays(points, ZSK_HISTORY_DAYS);
	assert.equal(year.length, 5);
	const c = keyChart(year, false, firstOfLast(points, ZSK_HISTORY_DAYS));
	/* And on the page itself, wired the same way. */
	const d: PageData = { revisions: [], count: 0, servers: [],
	    problems: [], changes: new Map(), coverage: coverage([], 0),
	    size: [], signing: [], keys: points, events: [], said: new Map(),
	    compliance: null, now: 0 };
	const zsks = historyPage(d).slice(historyPage(d)
	    .indexOf("ZSKs over the last year"));
	assert.match(zsks, /aria-label="The root zone's ZSKs, 2025-12-24 to 2026-12-23;/);
	assert.match(zsks, /No DNSSEC held from 2025-12-24 to 2026-12-18/);
	assert.match(c, /aria-label="The root zone's ZSKs, 2025-12-24 to 2026-12-23;/);
	assert.match(c, /<g class="gap"><title>No DNSSEC held from 2025-12-24 to 2026-12-18<\/title>/);
	assert.doesNotMatch(c, /class="brk"/, "no break in the axis");
	assert.equal(firstOfLast([], 365), undefined);
	/* Without from, or with one after the first day held, as before. */
	assert.match(keyChart(year, false), /ZSKs, 2026-12-19 to 2026-12-23;/);
	assert.match(keyChart(year, false, 20900), /ZSKs, 2026-12-19 to 2026-12-23;/);
});

test("Keys there when the ZSK window opens keep their real order", () => {
	/*
	 * ZSK 900 signs for a long while; ZSK 100 is published before the
	 * window opens and takes over inside it. The outgoing key's row
	 * comes first, though its tag is the higher.
	 */
	const rows = [];
	for (let i = 0; i < 400; i++) {
		const d = new Date(Date.UTC(2025, 10, 1 + i)).toISOString()
		    .slice(0, 10).replace(/-/g, "");
		const zsks = i < 20 ? [key(900, false, "z")] : i < 60 ?
		    [key(900, false, "z"), key(100, false)] :
		    [key(100, false, "z")];
		rows.push(row(Number(`${d}00`), [key(20326, true, "k"),
		    ...zsks]));
	}
	const points = keyPoints(rows);
	const year = lastDays(points, ZSK_HISTORY_DAYS);
	assert.equal(year[0].keys.filter((k) => !k.ksk).length, 2,
	    "both ZSKs there when the window opens");
	const y = (svg: string, tag: number) =>
	    Number(new RegExp(`<text[^>]*y="([\\d.]+)"[^>]*>ZSK ${tag}<`)
	    .exec(svg)?.[1]);
	const c = keyChart(year, false, firstOfLast(points, ZSK_HISTORY_DAYS),
	    points);
	assert.ok(y(c, 900) < y(c, 100), "outgoing above incoming");
	/* Without the history, the window alone puts them by tag. */
	const bare = keyChart(year, false);
	assert.ok(y(bare, 100) < y(bare, 900));
	const d: PageData = { revisions: [], count: 0, servers: [],
	    problems: [], changes: new Map(), coverage: coverage([], 0),
	    size: [], signing: [], keys: points, events: [], said: new Map(),
	    compliance: null, now: 0 };
	const zsks = historyPage(d).slice(historyPage(d)
	    .indexOf("ZSKs over the last year"));
	assert.ok(y(zsks, 900) < y(zsks, 100), "and so on the page");
});
