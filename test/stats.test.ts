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

/* The numbers behind the pictures, and the size of the root. */

import assert from "node:assert/strict";
import { test } from "node:test";
import { dayOf } from "../src/coverage.ts";
import { kindOf, zoneStats } from "../src/stats.ts";
import { sizeChart, sizePoints, sizeText } from "../src/size.ts";
import { MAX_STEPS, frame, niceStep, thin } from "../src/chart.ts";
import { sizeSentence, sizeTextPage } from "../src/page.ts";
import { parseZone } from "../src/zone.ts";

test("Types of TLD, as IANA has them", () => {
	assert.equal(kindOf("nl"), "cc");
	assert.equal(kindOf("yu"), "cc", "retired, but still two letters");
	assert.equal(kindOf("com"), "generic");
	assert.equal(kindOf("bank"), "generic");
	assert.equal(kindOf("arpa"), "special");
	assert.equal(kindOf("xn--p1ai"), "cc", ".рф");
	assert.equal(kindOf("xn--3e0b707e"), "cc", ".한국");
	assert.equal(kindOf("xn--zckzah"), "test", ".テスト");
	assert.equal(kindOf("xn--ngbc5azd"), "generic", ".شبكة");
	assert.equal(kindOf("xn--unknown"), "generic", "not in the snapshot");
	assert.equal(kindOf("constructor"), "generic", "not the prototype's");
	assert.equal(kindOf("co1"), "generic");
});

const ZONE = [
	".\t86400\tIN\tNS\ta.root-servers.net.",
	".\t172800\tIN\tDS\t20326 8 2 " + "AA".repeat(32),
	"nl.\t172800\tIN\tNS\tns1.dns.nl.",
	"nl.\t86400\tIN\tDS\t34112 8 2 " + "AB".repeat(32),
	"nl.\t86400\tIN\tDS\t34113 13 2 " + "AC".repeat(32),
	"NL.\t172800\tIN\tNS\tns2.dns.nl.",
	"com.\t172800\tIN\tNS\ta.gtld-servers.net.",
	"com.\t86400\tIN\tDS\t19718 13 2 " + "AD".repeat(32),
	"bank.\t172800\tIN\tNS\ta.nic.bank.",
	"arpa.\t172800\tIN\tNS\ta.ns.arpa.",
	"xn--zckzah.\t172800\tIN\tNS\tns.example.",
	"bank.\t86400\tIN\tDS\t1 8 1 " + "AE".repeat(20),
	"bank.\t86400\tIN\tDS\t1 8 2 " + "AF".repeat(32),
	"xn--p1ai.\t172800\tIN\tNS\ta.dns.ripn.net.",
	"ns1.dns.nl.\t172800\tIN\tA\t192.0.2.1",
	"orphan.\t86400\tIN\tDS\t1 8 2 " + "BA".repeat(32),
	"a.nic.bank.\t172800\tIN\tNS\tns.example.",
].join("\n") + "\n";

test("A revision's numbers", () => {
	const s = zoneStats(2026121900, parseZone(ZONE));
	assert.deepEqual(s, {
		serial: 2026121900, tlds: 6,
		kinds: { cc: 2, generic: 2, special: 1, test: 1 }, idn: 2,
		signed: 3,
		algorithms: { 8: 2, 13: 2 },
		digests: { 1: 1, 2: 3 },
	});
});

const row = (serial: number, cc: number, generic = 1000, special = 1,
    test = 0, idn = 150) => ({ serial, cc, generic, special, test, idn });

test("Each day shows its last revision; serials that are not dates are left out",
    () => {
	const p = sizePoints([row(2026121800, 1), row(2026121900, 2),
	    row(2026121901, 3), row(42, 4), row(2026122100, 5)]);
	assert.deepEqual(p.map((x) => [x.serial, x.kinds.cc, x.total]), [
		[2026121800, 1, 1002], [2026121901, 3, 1004],
		[2026122100, 5, 1006],
	]);
	assert.equal(p[1].day, dayOf(2026121901));
	assert.equal(sizeText(p[2]), "1,006 TLDs: 5 ccTLDs, 1,000 gTLDs and " +
	    "1 special use; 150 are IDNs");
	assert.equal(sizeSentence(p), "2026122100 has 1,006 TLDs: 5 ccTLDs, " +
	    "1,000 gTLDs and 1 special use; 150 are IDNs.");
	assert.equal(sizeSentence([]), "Nothing worked out yet.");
	assert.match(sizeTextPage(p), /\n\| 2026-12-19 \| 2026121901 \| 1004 \| 3 \| 1000 \| 1 \| 0 \| 150 \|\n/);
	const [a, b, c] = sizePoints([row(2008010100, 240, 20, 1, 11, 11),
	    row(2008010200, 0, 0, 0, 0, 0), row(2008010300, 2, 0, 0, 0, 1)]);
	assert.equal(sizeText(a), "272 TLDs: 240 ccTLDs, 20 gTLDs, 1 special " +
	    "use and 11 test; 11 are IDNs");
	assert.equal(sizeText(b), "0 TLDs; none are IDNs");
	assert.equal(sizeText(c), "2 TLDs: 2 ccTLDs; 1 is an IDN");
});

test("Thinning keeps the first and last and spreads the rest", () => {
	const many = sizePoints(Array.from({ length: 3000 }, (_, i) =>
	    row(Number(new Date(Date.UTC(2010, 0, 1) + i * 86400000)
	    .toISOString().slice(0, 10).replace(/-/g, "")) * 100, i)));
	const t = thin(many);
	assert.equal(t.length, MAX_STEPS);
	assert.equal(t[0], many[0]);
	assert.equal(t[t.length - 1], many[many.length - 1]);
	assert.equal(new Set(t).size, MAX_STEPS);
	assert.equal(thin(many.slice(0, 10)).length, 10);
});

test("A year's label is left out where it would touch an end's", () => {
	const labels = (first: string, last: string) => frame(
	    Date.parse(first) / 86400000, Date.parse(last) / 86400000, 10).out
	    .filter((l) => l.includes('y="202"')).map((l) => l.replace(/<[^>]*>/g, ""));
	/* 2026 falls 4 days, 2027 2 days, from an end of a year's axis. */
	assert.deepEqual(labels("2025-12-28", "2027-01-03"),
	    ["2025-12-28", "2027-01-03"]);
	/* Mid-year ends leave room for both years. */
	assert.deepEqual(labels("2025-06-01", "2027-06-01"),
	    ["2025-06-01", "2027-06-01", "2026", "2027"]);
});

test("Gridlines fall on round numbers", () => {
	assert.equal(niceStep(1435), 500);
	assert.equal(niceStep(300), 100);
	assert.equal(niceStep(260), 100);
	assert.equal(niceStep(250), 100);
	assert.equal(niceStep(240), 100);
	assert.equal(niceStep(200), 50);
	assert.equal(niceStep(0), 0.25);
});

test("The chart stacks the kinds and names each at the right", () => {
	assert.equal(sizeChart([]), "");
	const one = sizeChart(sizePoints([row(2026121900, 248, 1125)]));
	assert.equal((one.match(/<path /g) ?? []).length, 4);
	assert.match(one, /<text x="44" y="[0-9.]+" class="tick" text-anchor="start">2026-12-19<\/text>/);
	assert.match(one, /class="hit"><title>2026-12-19 \(2026121900\): 1,374 TLDs: 248 ccTLDs/);
	const ys = [...one.matchAll(/class="name">[^<]*/g)].map((m) => m[0]);
	assert.deepEqual(ys, ['class="name">248 ccTLDs',
	    'class="name">1,125 gTLDs', 'class="name">1 special use'],
	    "test is never above nought, so not named");
	assert.match(one, /class="s3"\/><text [^>]*>1 special use</,
	    "the swatch has its type's colour");
	/* Labels never closer than 13 units, though special is a sliver. */
	const ly = [...one.matchAll(/<text x="[0-9.]+" y="([0-9.]+)" class="name">/g)]
	    .map((m) => Number(m[1]));
	for (let i = 1; i < ly.length; i++)
		assert.ok(ly[i - 1] - ly[i] >= 13, `labels ${ly}`);
	assert.ok(Math.min(...ly) >= 8, "inside the top");
	assert.match(one, /<path d="M44,23\.1L644,23\.1L644,23\.2L44,23\.2Z" class="s3">/,
	    "special use on top of the rest");
	const was = sizeChart(sizePoints([row(2008010100, 240, 20, 1, 11),
	    row(2026121900, 248, 1125)]));
	assert.match(was, /class="s4"\/><text [^>]*>0 test</,
	    "a type once there is named, at nought");
	const gap = sizeChart(sizePoints([row(2008010100, 240, 20, 0, 11)]));
	assert.match(gap, /class="s4"\/><text [^>]*>11 test</,
	    "test keeps its colour with no special use before it");
	/* Two slivers at the bottom are pushed apart upwards. */
	const thin2 = sizeChart(sizePoints([row(2026121900, 5, 5)]));
	const ty = [...thin2.matchAll(/<text x="[0-9.]+" y="([0-9.]+)" class="name">/g)]
	    .map((m) => Number(m[1]));
	assert.ok(ty[0] - ty[1] >= 13, `labels ${ty}`);
	assert.ok(ty[0] <= 192, "the lowest label stays by its band");
	/* Two days: the first step runs to the second, the last for a day. */
	const two = sizeChart(sizePoints([row(2026121800, 248),
	    row(2026121900, 250)]));
	const hits = [...two.matchAll(/<rect x="([0-9.]+)" y="8" width="([0-9.]+)" height="180" class="hit">/g)]
	    .map((m) => [Number(m[1]), Number(m[2])]);
	assert.deepEqual(hits, [[44, 300], [344, 300]]);
	assert.match(two, /<path d="M44,158\.2L344,158\.2L344,158L644,158L/);
	assert.match(two, /<text x="644" y="[0-9.]+" class="tick" text-anchor="end">2026-12-19<\/text>/);
});
