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

/* The numbers behind the visualisations, and the size of the root. */

import assert from "node:assert/strict";
import { test } from "node:test";
import { dayOf } from "../src/coverage.ts";
import { apexKeys, kindOf, rsaBits, zoneStats } from "../src/stats.ts";
import { keyTag } from "../src/dnssec.ts";
import { sizeChart, sizePoints, sizeText } from "../src/size.ts";
import { MAX_STEPS, MONTHLY_DAYS, frame, gapSpan, niceStep, pickBreak, thin } from "../src/chart.ts";
import { sizePage, sizeSentence, sizeTextPage } from "../src/page.ts";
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
		digests: { 1: 1, 2: 3 }, keys: [],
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
	const html = sizePage(p);
	assert.match(html, /<tr><td>2026-12-19<\/td><td class="num"><a href="\/2026121901">2026121901<\/a><\/td><td class="num">1,004<\/td>/);
	assert.ok(html.indexOf("2026-12-21") < html.indexOf("2026-12-19"),
	    "newest first");
	assert.match(html, /<link rel="alternate" type="text\/plain" href="\/size.txt">/);
	assert.match(html, /<meta http-equiv="refresh" content="60">/);
	assert.doesNotMatch(html, /<script/);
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
	/* 2026 falls 4 days, 2028 2 days, from an end of the axis. */
	assert.deepEqual(labels("2025-12-28", "2028-01-03"),
	    ["2025-12-28", "2028-01-03", "2027"]);
	/* Mid-year ends leave room for every year. */
	assert.deepEqual(labels("2025-06-01", "2028-06-01"),
	    ["2025-06-01", "2028-06-01", "2026", "2027", "2028"]);
});

test("Two years or less are marked month by month", () => {
	const at = (first: string, last: string) => frame(
	    Date.parse(first) / 86400000, Date.parse(last) / 86400000, 10).out;
	const labels = (first: string, last: string) => at(first, last)
	    .filter((l) => l.includes('y="202"')).map((l) => l.replace(/<[^>]*>/g, ""));
	const marks = (first: string, last: string) => (at(first, last)
	    .find((l) => l.includes('class="mark"'))!.match(/M/g) ?? []).length;
	/*
	 * A year: twelve month starts and the two ends. 1 January is
	 * named by its year, though here it is too near the start to fit,
	 * and so is 1 December to the end.
	 */
	assert.equal(marks("2025-12-24", "2026-12-23"), 14);
	assert.deepEqual(labels("2025-12-24", "2026-12-23"),
	    ["2025-12-24", "2026-12-23", "Feb", "Mar", "Apr", "May", "Jun",
	    "Jul", "Aug", "Sep", "Oct", "Nov"]);
	assert.ok(labels("2026-03-15", "2027-03-15").includes("2027"),
	    "1 January named by its year");
	/* Two years, just: still monthly. Longer: years only. */
	assert.equal(marks("2025-01-01", "2027-01-02"), 2 + 24);
	assert.equal(marks("2025-01-01", "2027-01-03"), 2 + 2);
	assert.equal(MONTHLY_DAYS, 731);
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
	assert.equal((one.match(/<path (?!d="[^"]*" class="mark")/g) ?? []).length, 4);
	assert.match(one, /<text x="44" y="[0-9.]+" class="tick" text-anchor="middle">2026-12-19<\/text>/);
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
	assert.match(two, /<text x="644" y="[0-9.]+" class="tick" text-anchor="middle">2026-12-19<\/text>/);
});

test("Days with no revision show as gaps, not as the day before", () => {
	const gapped = sizeChart(sizePoints([row(2026121000, 248),
	    row(2026121100, 249), row(2026121500, 250), row(2026121700, 251),
	    row(2026121800, 252)]));
	const blanks = [...gapped.matchAll(/<g class="gap"><title>([^<]*)<\/title><rect x="[0-9.]+" y="8" width="[0-9.]+" height="180"\/>/g)]
	    .map((m) => m[1]);
	assert.deepEqual(blanks, ["No revision held from 2026-12-12 to " +
	    "2026-12-14", "No revision held for 2026-12-16"]);
	/* Drawn over the steps and the hover columns, so its title wins. */
	assert.ok(gapped.indexOf('class="gap"') > gapped.lastIndexOf('class="hit"'));
	/* Every day held, thinned or not: no gaps. */
	const daily = [];
	for (let d = Date.UTC(2020, 0, 1); d <= Date.UTC(2026, 11, 19);
	    d += 86400000)
		daily.push(row(Number(new Date(d).toISOString().slice(0, 10)
		    .replaceAll("-", "")) * 100, 248));
	assert.doesNotMatch(sizeChart(sizePoints(daily)), /class="gap"/);
	/* One day missing in seven years is narrower than a pixel: left out. */
	daily.splice(1000, 1);
	assert.doesNotMatch(sizeChart(sizePoints(daily)), /class="gap"/);
	/* Over 600 days a day is a pixel, and a missing one is drawn. */
	const days600 = daily.slice(0, 600);
	days600.splice(300, 1);
	assert.match(sizeChart(sizePoints(days600)),
	    /<g class="gap"><title>[^<]*<\/title><rect x="[0-9.]+" y="8" width="1" height="180"\/>/);
});

test("A lone day among gaps, or the newest, shows at least a pixel wide",
    () => {
	const c = sizeChart(sizePoints([row(2000010100, 248),
	    row(2013060100, 249), row(2026121900, 250)]));
	const g = [...c.matchAll(/<rect x="([0-9.]+)" y="8" width="([0-9.]+)" height="180"\/>/g)]
	    .map((m) => [Number(m[1]), +(Number(m[1]) + Number(m[2])).toFixed(1)]);
	assert.equal(g.length, 2);
	/* The first day, the lone one in 2013 and the newest each keep a pixel. */
	assert.ok(g[0][0] >= 45, `first ${g[0]}`);
	assert.ok(g[1][0] - g[0][1] >= 1, `lone ${g}`);
	assert.equal(g[1][1], 643);
	assert.match(c, /L643,[0-9.]+L644,/);
	/* The gridlines carry on across each gap. */
	const gap = /<g class="gap">.*?<\/g>/.exec(c)![0];
	assert.equal([...gap.matchAll(/class="grid"/g)].length,
	    [...c.matchAll(/<line x1="44" x2="644" [^>]*class="grid"/g)].length);
});

/* The root's keys on 19 December 2026, as the root servers had them. */
const KSK2017 = "AwEAAaz/tAm8yTn4Mfeh5eyI96WSVexTBAvkMgJzkKTOiW1vkIbzxeF3+/4RgWOq7HrxRixHlFlExOLAJr5emLvN7SWXgnLh4+B5xQlNVz8Og8kvArMtNROxVQuCaSnIDdD5LKyWbRd2n9WGe2R8PzgCmr3EgVLrjyBxWezF0jLHwVN8efS3rCj/EWgvIWgb9tarpVUDK/b58Da+sqqls3eNbuv7pr+eoZG+SrDK6nWeL3c6H5Apxz7LjVc1uTIdsIXxuOLYA4/ilBmSVIzuDWfdRUfhHdY6+cn8HFRm+2hM8AnXGXws9555KrUB5qihylGa8subX2Nn6UwNR1AkUTV74bU=";
const KSK2024 = "AwEAAa96jeuknZlaeSrvyAJj6ZHv28hhOKkx3rLGXVaC6rXTsDc449/cidltpkyGwCJNnOAlFNKF2jBosZBU5eeHspaQWOmOElZsjICMQMC3aeHbGiShvZsx4wMYSjH8e7Vrhbu6irwCzVBApESjbUdpWWmEnhathWu1jo+siFUiRAAxm9qyJNg/wOZqqzL/dL/q8PkcRU5oUKEpUge71M3ej2/7CPqpdVwuMoTvoB+ZOT4YeGyxMvHmbrxlFzGOHOijtzN+u1TQNatX2XBuzZNQ1K+s2CXkPIZo7s6JgZyvaBevYtxPvYLw4z9mR7K2vaF18UYH9Z9GNUUeayffKC73PYc=";
const ZSK = "AwEAAcorNxNc9t0ue1ZenPjVMRujlQ2YLBJ0pR/4XMjHby9vr03cRxFSKnWpxeg5PL384D9VeqdS1bjrGyTsHtoagzI3NiXFd8sjHMOnZxu5pp/+UBIg7tasYgVMMdUiM1Yu/c+t30d1Qw/v6NYLNnOnywTu6HuUh7Y1sZRq/GZcrxLENXHQoyKpOrOr8R3+qd6wK69IKB80ZBZtkX9rdEqKJk+yYXjEZzZ0zkAFthmNgCreAoU9PVlU66dyOsaLjf3wKUlUm9SNOKs+tK6LuSmRbK6+1T/tPaRaMBSEuv2G6vXfnJ1uyMbGvtpRn/YDcvTjrp6DzE6XyF44QdwJ3oKx4ek=";
const sig = (type: string, tag: number) => `.\t172800\tIN\tRRSIG\t${type} 8 0 ` +
    `172800 20261231000000 20261210000000 ${tag} . ${"AAAA".repeat(64)}`;

test("The root's own keys, and what each signs", () => {
	const rrs = parseZone([
		`.\t172800\tIN\tDNSKEY\t257 3 8 ${KSK2024}`,
		`.\t172800\tIN\tDNSKEY\t257 3 8 ${KSK2017}`,
		`.\t172800\tIN\tDNSKEY\t256 3 8 ${ZSK}`,
		sig("DNSKEY", 38696), sig("SOA", 8763), sig("NS", 20326),
		sig("DNSKEY", 8763).replace("DNSKEY 8 ", "DNSKEY 13 "),
		sig("DNSKEY", 20326).replace(" . ", " nl. "),
		"nl.\t86400\tIN\tRRSIG\tDNSKEY 8 1 86400 20261231000000 " +
		    `20261210000000 20326 . ${"AAAA".repeat(64)}`,
		".\t86400\tIN\tSOA\ta.root-servers.net. nstld.verisign-grs.com. " +
		    "2026121900 1800 900 604800 86400",
	].join("\n") + "\n");
	const rsa = { algorithm: 8, bits: 2048, revoked: false };
	assert.deepEqual(apexKeys(rrs), [
		{ tag: 8763, ksk: false, ...rsa, signsKeys: false, signsZone: true },
		{ tag: 20326, ksk: true, ...rsa, signsKeys: false,
		    signsZone: false },
		{ tag: 38696, ksk: true, ...rsa, signsKeys: true, signsZone: false },
	], "a signature below the apex, over other RRsets, by another " +
	    "algorithm or by another signer does not count");
	/* Revoked, KSK-2017 has another tag, and signs the keys with it. */
	const revoked = parseZone(`.\t172800\tIN\tDNSKEY\t385 3 8 ${KSK2017}\n`)[0];
	const rtag = keyTag(revoked.rdata);
	assert.notEqual(rtag, 20326);
	assert.deepEqual(apexKeys([revoked, ...parseZone(sig("DNSKEY", rtag) +
	    "\n")]), [{ tag: 20326, ksk: true, revoked: true, algorithm: 8,
	    bits: 2048, signsKeys: true, signsZone: false }]);
	assert.deepEqual(apexKeys([revoked, ...parseZone(".\t172800\tIN\t" +
	    `DNSKEY\t257 3 8 ${KSK2017}\n`)]).map((k) => k.revoked),
	    [false, true], "the unrevoked first");
	/* Only RSA keys have a length worth giving. */
	assert.equal(apexKeys(parseZone(".\t172800\tIN\tDNSKEY\t256 3 13 " +
	    "AAAA".repeat(21) + "AA==\n"))[0].bits, null);
});

test("An RSA modulus's length in bits", () => {
	assert.equal(rsaBits(new Uint8Array([3, 1, 0, 1, 0x7f, 0xff])), 15);
	assert.equal(rsaBits(new Uint8Array([1, 3, 0, 0, 0x80, 0])), 16,
	    "leading zero octets are not counted");
	assert.equal(rsaBits(new Uint8Array([0, 0, 1, 3, 1, 0])), 9,
	    "a long exponent length");
	assert.equal(rsaBits(new Uint8Array([3, 1, 0, 1])), null, "no modulus");
	assert.equal(rsaBits(new Uint8Array([0, 0, 0, 1])), null);
	assert.equal(rsaBits(new Uint8Array([])), null);
});

test("The longest gap, if long enough, breaks the time axis", () => {
	assert.equal(pickBreak([]), null);
	assert.equal(pickBreak([100]), null);
	/* 29 days missing in 60: too short. 30 in 400: too small a share. */
	assert.equal(pickBreak([0, 30, 59]), null);
	assert.equal(pickBreak([0, ...Array.from({ length: 369 }, (_, i) =>
	    31 + i)]), null);
	assert.deepEqual(pickBreak([0, 31, 299]), { from: 32, next: 299 });
	assert.deepEqual(pickBreak([0, 1, 41, 70, 300]), { from: 71, next: 300 });
	/* 1999 to 2004, then 2022 on: the gap gets 12 pixels, the rest 588. */
	const rows = [row(1999053100, 243), row(2004063000, 250),
	    row(2022010100, 1500), row(2026121900, 1435)];
	const c = sizeChart(sizePoints(rows));
	const brk = /<g class="gap"><title>No revision held from 2004-07-01 to 2021-12-31<\/title><rect x="([0-9.]+)" y="8" width="([0-9.]+)"/.exec(c)!;
	assert.ok(brk, "the break is a gap");
	/* Twelve, less the pixel each neighbouring day keeps. */
	assert.ok(Number(brk[2]) > 10 && Number(brk[2]) <= 12, brk[2]);
	assert.match(c, /class="brk"\/>/);
	assert.equal([...c.matchAll(/class="brk"/g)].length, 1);
	/* No year inside it, though there are years either side. */
	for (let yr = 2005; yr <= 2021; yr++)
		assert.doesNotMatch(c, new RegExp(`>${yr}</text>`));
	assert.match(c, />2003<\/text>/);
	assert.match(c, />2023<\/text>/);
	/* 1999-2004 is five years of the eleven held: over 40% of the room. */
	assert.ok(Number(brk[1]) > 44 + 0.4 * 588, `${brk[1]}`);
});

test("Years inside the break do not thin out the years outside it", () => {
	/*
	 * 2010 to mid-2019 is nine new years; the break, a year from July
	 * 2014, holds one of them. Eight left, every one labelled.
	 */
	const rows = [];
	for (let d = Date.UTC(2010, 0, 1); d <= Date.UTC(2019, 5, 1);
	    d += 86400000)
		if (d < Date.UTC(2014, 6, 1) || d >= Date.UTC(2015, 5, 26))
			rows.push(row(Number(new Date(d).toISOString().slice(0, 10)
			    .replaceAll("-", "")) * 100, 248));
	const c = sizeChart(sizePoints(rows));
	assert.match(c, /class="brk"/);
	assert.match(c, />2013<\/text>/);
	assert.doesNotMatch(c, />2015<\/text>/);
});

test("Months inside the break get no tick", () => {
	/* 2025 held, but for 15 April to 20 September: the break. */
	const rows = [];
	for (let d = Date.UTC(2025, 0, 1); d <= Date.UTC(2025, 11, 31);
	    d += 86400000)
		if (d < Date.UTC(2025, 3, 15) || d > Date.UTC(2025, 8, 20))
			rows.push(row(Number(new Date(d).toISOString().slice(0, 10)
			    .replaceAll("-", "")) * 100, 248));
	const c = sizeChart(sizePoints(rows));
	assert.match(c, /class="brk"/);
	assert.match(c, />Mar<\/text>/);
	assert.match(c, />Oct<\/text>/);
	for (const m of ["May", "Jun", "Jul", "Aug", "Sep"])
		assert.doesNotMatch(c, new RegExp(`>${m}</text>`), m);
	/* The two ends, and Feb to Apr and Oct to Dec: May to Sep are out. */
	assert.equal(/class="mark"/.test(c) ? c.match(/<path d="([^"]*)" class="mark"/)![1]
	    .match(/M/g)!.length : 0, 8);
});

test("A lone day just after the break keeps a pixel", () => {
	/* 0..99 held, the break to 1500, held alone, then 1600..6000. */
	const held = [];
	for (let d = 0; d <= 99; d++)
		held.push(d);
	held.push(1500);
	for (let d = 1600; d <= 6000; d++)
		held.push(d);
	const f = frame(0, 6000, 0, 180, false, held);
	assert.notEqual(f.brk, null);
	assert.equal(f.brk?.next, 1500);
	const before = gapSpan(f, 99, 1500), after = gapSpan(f, 1500, 1600);
	assert.ok(before !== null && after !== null);
	assert.ok(after[0] - before[1] >= 1,
	    `day 1500 has ${after[0] - before[1]}px`);
});

test("Each year's start has a mark on the axis, its label centred on it", () => {
	/* 2020 to the end of 2023: four years over 600 pixels. */
	const rows = [];
	for (let d = Date.UTC(2020, 0, 1); d <= Date.UTC(2023, 11, 31);
	    d += 86400000)
		rows.push(row(Number(new Date(d).toISOString().slice(0, 10)
		    .replaceAll("-", "")) * 100, 248));
	const c = sizeChart(sizePoints(rows));
	const marks = /<path d="([^"]*)" class="mark"\/>/.exec(c)?.[1] ?? "";
	const at = [...marks.matchAll(/M([0-9.]+),[0-9.]+v([0-9])/g)]
	    .map((m) => [Number(m[1]), Number(m[2])]);
	/* Both ends, and 1 January 2021, 2022 and 2023. */
	assert.equal(at.length, 5, marks);
	const y21 = at.find(([, v], i) => i >= 2 && v === 5)?.[0] ?? -1;
	assert.ok(Math.abs(y21 - (44 + 600 * 366 / 1461)) < 0.1, marks);
	assert.match(c, new RegExp(`<text x="${y21}" ` +
	    `y="[0-9.]+" class="tick" text-anchor="middle">2021</text>`));
});

test("Years with no label get a shorter mark", () => {
	/* 2000 to 2025: labels every few years, a mark every year. */
	const rows = [];
	for (let d = Date.UTC(2000, 0, 1); d <= Date.UTC(2025, 11, 31);
	    d += 7 * 86400000)
		rows.push(row(Number(new Date(d).toISOString().slice(0, 10)
		    .replaceAll("-", "")) * 100, 248));
	const c = sizeChart(sizePoints(rows));
	const marks = /<path d="([^"]*)" class="mark"\/>/.exec(c)?.[1] ?? "";
	const long = [...marks.matchAll(/M([0-9.]+),[0-9.]+v5/g)].map((m) => Number(m[1]));
	const short = (marks.match(/v3/g) ?? []).length;
	assert.equal(long.length - 2 + short, 25, "one a year, and the ends");
	assert.ok(short > 0, marks);
	const labels = [...c.matchAll(/<text x="([0-9.]+)" y="[0-9.]+" class="tick" text-anchor="middle">(20[0-9][0-9])<\/text>/g)]
	    .map((m) => Number(m[1]));
	assert.ok(labels.length > 1);
	for (const x of labels)
		assert.ok(long.some((l) => Math.abs(l - x) < 0.11), `${x} in ${long}`);
});

test("Both ends are labelled, however short the span", () => {
	/* The ends are always the plot's width apart, so they never touch. */
	const c = sizeChart(sizePoints([row(2026121800, 248),
	    row(2026121900, 248)]));
	assert.match(c, /<text x="44" y="[0-9.]+" class="tick" text-anchor="middle">2026-12-18<\/text>/);
	assert.match(c, /<text x="644" y="[0-9.]+" class="tick" text-anchor="middle">2026-12-19<\/text>/);
});
