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
import { MAX_STEPS, niceStep, sizeChart, sizePoints, sizeText, thin }
    from "../src/size.ts";
import { sizeSentence, sizeTextPage } from "../src/page.ts";
import { parseZone } from "../src/zone.ts";

test("Kinds of TLD, by their names", () => {
	assert.equal(kindOf("nl"), "cc");
	assert.equal(kindOf("com"), "legacy");
	assert.equal(kindOf("arpa"), "legacy");
	assert.equal(kindOf("museum"), "legacy");
	assert.equal(kindOf("xxx"), "legacy");
	assert.equal(kindOf("bank"), "gtld");
	assert.equal(kindOf("co1"), "gtld");
	assert.equal(kindOf("xn--p1ai"), "idn");
	assert.equal(kindOf("xn--3e0b707e"), "idn");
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
		serial: 2026121900, tlds: 4,
		kinds: { cc: 1, legacy: 1, gtld: 1, idn: 1 },
		signed: 3,
		algorithms: { 8: 2, 13: 2 },
		digests: { 1: 1, 2: 3 },
	});
});

const row = (serial: number, cc: number, legacy = 23, gtld = 1000,
    idn = 150) => ({ serial, cc, legacy, gtld, idn });

test("Each day shows its last revision; serials that are not dates are left out",
    () => {
	const p = sizePoints([row(2026121800, 1), row(2026121900, 2),
	    row(2026121901, 3), row(42, 4), row(2026122100, 5)]);
	assert.deepEqual(p.map((x) => [x.serial, x.kinds.cc, x.total]), [
		[2026121800, 1, 1174], [2026121901, 3, 1176],
		[2026122100, 5, 1178],
	]);
	assert.equal(p[1].day, dayOf(2026121901));
	assert.equal(sizeText(p[2]), "1,178 TLDs: 5 ccTLDs, 23 legacy " +
	    "gTLDs, 1,000 new gTLDs and 150 IDN TLDs");
	assert.equal(sizeSentence(p), "2026122100 has 1,178 TLDs: 5 ccTLDs, " +
	    "23 legacy gTLDs, 1,000 new gTLDs and 150 IDN TLDs.");
	assert.equal(sizeSentence([]), "Nothing worked out yet.");
	assert.match(sizeTextPage(p), /\n\| 2026-12-19 \| 2026121901 \| 1176 \| 3 \| 23 \| 1000 \| 150 \|\n/);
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
	const one = sizeChart(sizePoints([row(2026121900, 248)]));
	assert.equal((one.match(/<path /g) ?? []).length, 4);
	assert.match(one, /<text x="44" y="[0-9.]+" class="tick" text-anchor="start">2026-12-19<\/text>/);
	assert.match(one, /class="hit"><title>2026-12-19 \(2026121900\): 1,421 TLDs: 248 ccTLDs/);
	const ys = [...one.matchAll(/class="name">[^<]*/g)].map((m) => m[0]);
	assert.deepEqual(ys, ['class="name">248 ccTLDs',
	    'class="name">23 legacy gTLDs', 'class="name">1,000 new gTLDs',
	    'class="name">150 IDN TLDs']);
	/* Labels never closer than 13 units, though legacy is a sliver. */
	const ly = [...one.matchAll(/<text x="[0-9.]+" y="([0-9.]+)" class="name">/g)]
	    .map((m) => Number(m[1]));
	for (let i = 1; i < ly.length; i++)
		assert.ok(ly[i - 1] - ly[i] >= 13, `labels ${ly}`);
	assert.ok(Math.min(...ly) >= 8, "inside the top");
	assert.match(one, /<path d="M44,17\.5L644,17\.5L644,35\.5L44,35\.5Z" class="s4">/,
	    "IDN on top of the rest");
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
