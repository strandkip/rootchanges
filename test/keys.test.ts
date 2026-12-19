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

/* The root's own keys, and their chart. */

import assert from "node:assert/strict";
import { test } from "node:test";
import { keyChart, keyPoints, keySentence, keySpans, keyText }
    from "../src/keys.ts";
import { keysPage, keysTextPage } from "../src/page.ts";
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
	assert.equal(keyText(key(20326, true)), "KSK 20326 (RSASHA256, 2048 bits)");
	assert.equal(keyText(key(7, false, "", false, 13, null)),
	    "ZSK 7 (ECDSAP256SHA256)");
	assert.equal(keySentence(ROLL.slice(0, 1)), "In 2026101000, the root's " +
	    "DNSKEY RRset holds 3 keys: KSK 20326 (RSASHA256, 2048 bits), " +
	    "signing the DNSKEY RRset; KSK 38696 (RSASHA256, 2048 bits), " +
	    "published, not signing; and ZSK 8763 (RSASHA256, 2048 bits), " +
	    "signing the zone.");
	assert.equal(keySentence(keyPoints([row(2010071500,
	    [key(19036, true, "kz", false, 8, 2048)])])), "In 2010071500, the " +
	    "root's DNSKEY RRset holds 1 key: KSK 19036 (RSASHA256, 2048 " +
	    "bits), signing the DNSKEY RRset and the zone.");
	assert.equal(keySentence(keyPoints([row(2026101000, [])])),
	    "In 2026101000, the root's DNSKEY RRset holds no keys.");
	assert.equal(keySentence([]), "Nothing worked out yet.");
	const r = keySentence(keyPoints([row(2026101000,
	    [key(5, true, "k", true)])]));
	assert.match(r, /KSK 5 \(RSASHA256, 2048 bits\), revoked\.$/);
});

test("The chart: KSK lanes above ZSK lanes, a bar per run", () => {
	assert.equal(keyChart([]), "");
	const c = keyChart(ROLL);
	const bars = [...c.matchAll(/<title>([^<]*)<\/title><rect x="([0-9.]+)" y="([0-9.]+)" width="([0-9.]+)" height="10" rx="2" class="([^"]*)"\/>/g)]
	    .map((m) => ({ t: m[1].replace(/ \(RSASHA256, 2048 bits\)/, ""),
	    x: +m[2], y: +m[3], w: +m[4], cls: m[5] }));
	assert.equal(bars.length, 8);
	const by = (t: string) => bars.find((b) => b.t.startsWith(t))!;
	/* Two KSK lanes at 8 and 22, then a gap, then two ZSK lanes. */
	assert.equal(by("KSK 20326, signing").y, 8);
	assert.equal(by("KSK 38696, published").y, 22);
	assert.equal(by("ZSK 8763").y, 48);
	assert.equal(by("ZSK 1234, published").y, 62);
	assert.equal(by("KSK 20326, revoked").y, 8, "same key, same lane");
	assert.equal(by("KSK 20326, signing").cls, "s2");
	assert.equal(by("KSK 38696, published").cls, "s2 pale");
	assert.equal(by("KSK 20326, revoked").cls, "s2 rev");
	assert.equal(by("ZSK 8763").cls, "s1");
	/* Five days over 600 units: 120 a day. A bar followed by the same
	 * key's next one leaves a gap of 2; one that ends does not. */
	assert.equal(by("KSK 20326, signing").x, 44);
	assert.equal(by("KSK 20326, signing").w, 118);
	assert.equal(by("ZSK 8763").w, 360, "it ends");
	assert.equal(by("KSK 38696, signing").w, 480, "to the end");
	assert.equal(by("KSK 20326, signing").t, "KSK 20326, signing the " +
	    "DNSKEY RRset: 2026-10-10 (2026101000) to 2026-10-10 (2026101000)");
	assert.match(c, />KSKs<\/text>/);
	assert.match(c, />ZSKs<\/text>/);
	assert.match(c, /class="s2"\/><text [^>]*class="name">KSK 38696 signing</);
	assert.match(c, /class="s1"\/><text [^>]*class="name">ZSK 1234 signing</);
	assert.doesNotMatch(c, /class="name">KSK 20326/, "gone: no name");
	const p = keyChart(ROLL.slice(0, 1));
	assert.match(p, /class="s2 pale"\/><text [^>]*class="name">KSK 38696 published</);
	assert.match(c, /aria-label="The root's DNSKEYs, 2026-10-10 to 2026-10-14; now the root's DNSKEY RRset holds 2 keys/);
	/* Only ZSKs: no KSK lanes or gap; a key that starts the day the
	 * last ended takes its lane. */
	const z = keyChart(keyPoints([row(2026101000, [key(1, false, "z")]),
	    row(2026101100, [key(2, false, "z")])]));
	assert.equal([...z.matchAll(/ y="8" width="[0-9.]+" height="10"/g)]
	    .length, 2);
	assert.doesNotMatch(z, /KSKs/);
});

test("The text page lists every run", () => {
	const t = keysTextPage(ROLL);
	assert.match(t, /\n\| Key \| Doing \| From \| Serial \| To \| Serial \|\n/);
	assert.match(t, /\n\| KSK 20326 \(RSASHA256, 2048 bits\) \| revoked \| 2026-10-13 \| 2026101300 \| 2026-10-13 \| 2026101300 \|\n/);
	assert.match(t, /\nIn 2026101400, the root's DNSKEY RRset holds 2 keys: KSK 38696 .*\.\n$/);
	assert.match(keysTextPage([]), /\|\n\nNothing worked out yet\.\n$/);
	const h = keysPage(ROLL);
	assert.match(h, /<h1>The root's own keys<\/h1>/);
	assert.match(h, /<tr><td>KSK 20326 \(RSASHA256, 2048 bits\)<\/td><td>revoked<\/td><td>2026-10-13<\/td><td class="num"><a href="\/2026101300">2026101300<\/a><\/td>/);
	assert.match(h, /<p>In 2026101400, the root's DNSKEY RRset holds 2 keys: KSK 38696 /);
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
	const c = keyChart(keyPoints([row(2026101000, [key(1, false, "z")]),
	    row(2026101200, [key(1, false, "z")])]));
	assert.match(c, /class="gap"><title>No DNSSEC held for 2026-10-11<\/title>/);
});

test("The keys chart starts at the first signed root; unsigned days are gaps", () => {
	const c = keyChart(keyPoints([row(2026100800, []), row(2026100900, []),
	    row(2026101000, [key(1, false, "z")]), row(2026101100, []),
	    row(2026101200, [key(1, false, "z")])]));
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
