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

/* Compliance (decision 0013): each check, its dates and its verdicts. */

import assert from "node:assert/strict";
import { test } from "node:test";
import { CHECKS, checkRevision, complianceEvents, serialAfter, summarise,
    type Result, type Verdict, windowDays } from "../src/compliance.ts";
import { parseZone } from "../src/zone.ts";
import { baseZone } from "./helpers.ts";

const NOW = Date.UTC(2026, 11, 21);
const KEY = ".\t172800\tIN\tDNSKEY\t257 3 8 AwEAAQ==";

/* The test zone's root server address is glue only if net is delegated. */
const NET = "net.\t172800\tIN\tNS\ta.gtld-servers.net.\n";

function check(id: string, text: string, at = NOW,
    previous: number | null = 2026122000): Result {
	const r = checkRevision(2026122100, previous, at,
	    parseZone(text.replace(/\n?$/, "\n") + NET))
	    .find((x) => x.check === id);
	assert.ok(r !== undefined);
	return r;
}

test("Every check cites a reference, and every result names a check", () => {
	for (const c of CHECKS)
		assert.ok(c.references.length > 0 && c.references.every((r) =>
		    r.text !== ""), c.id);
	const ids = checkRevision(1, null, NOW, parseZone(baseZone(1)))
	    .map((r) => r.check);
	assert.deepEqual(ids, CHECKS.map((c) => c.id));
});

test("Serials follow RFC 1982's arithmetic, wrapping included", () => {
	assert.equal(serialAfter(2026122000, 2026122100), true);
	assert.equal(serialAfter(2026122100, 2026122100), false);
	assert.equal(serialAfter(2026122100, 2026122000), false);
	assert.equal(serialAfter(0xfffffff0, 5), true);
	assert.equal(serialAfter(5, 0xfffffff0), false);
	/* Exactly half way round is undefined, so not after. */
	assert.equal(serialAfter(0, 0x80000000), false);
	const z = baseZone(2026122100);
	assert.equal(check("serial", z).verdict, "consistent");
	assert.equal(check("serial", z, NOW, 2026122200).verdict,
	    "inconsistent");
	assert.equal(check("serial", z, NOW, null).verdict, "not checked");
});

test("The root zone holds only its apex, delegations and glue", () => {
	assert.equal(check("delegation-only", baseZone(2026122100) + KEY)
	    .verdict, "consistent");
	/* Glue: ns1.example. is named by example.'s and xn--p1ai.'s NS. */
	assert.equal(check("delegation-only", baseZone(2026122100)).detail, "");
	/* Addresses below a cut that no NS names: not glue, but harmless. */
	for (const extra of [
		"stray.example.\t3600\tIN\tA\t192.0.2.8",
		"a.b.xn--p1ai.\t3600\tIN\tAAAA\t2001:db8::8",
		"example.\t3600\tIN\tA\t192.0.2.9",	/* at the cut */
	]) {
		const r = check("delegation-only", baseZone(2026122100, extra));
		assert.equal(r.verdict, "consistent", extra);
		assert.match(r.detail, /^addresses below a zone cut that no NS record names, so not glue: /);
	}
	for (const extra of [
		"www.example.\t3600\tIN\tTXT\t\"hello\"",	/* below a TLD */
		"example.\t3600\tIN\tTXT\t\"hello\"",	/* at a TLD */
		".\t3600\tIN\tTXT\t\"hello\"",		/* at the apex */
		".\t3600\tIN\tA\t192.0.2.1",		/* an address at the apex */
	]) {
		const r = check("delegation-only", baseZone(2026122100, extra));
		assert.equal(r.verdict, "inconsistent", extra);
		assert.match(r.detail, /^records that are neither the apex's own nor part of a delegation: /);
	}
});

test("Glue is found whatever the case of the NS target", () => {
	const z = baseZone(2026122100, "xn--p1ai.\t172800\tIN\tNS\t" +
	    "NS2.Example.\nNS2.EXAMPLE.\t172800\tIN\tA\t192.0.2.2");
	assert.deepEqual(check("delegation-only", z),
	    { check: "delegation-only", verdict: "consistent", detail: "" });
});

test("Addresses no NS names are noted after what is inconsistent", () => {
	const z = baseZone(2026122100, "stray.example.\t3600\tIN\tA\t" +
	    "192.0.2.8\nwww.example.\t3600\tIN\tTXT\t\"hello\"");
	assert.equal(check("delegation-only", z).detail, "records that are " +
	    "neither the apex's own nor part of a delegation: www.example. TXT; " +
	    "addresses below a zone cut that no NS record names, so not glue: " +
	    "stray.example. A");
});

test("A DS with no NS at its TLD is no delegation", () => {
	const r = check("delegation-only", baseZone(2026122100,
	    "nowhere.\t3600\tIN\tDS\t1 13 2 " + "00".repeat(32)));
	assert.equal(r.verdict, "inconsistent");
	assert.equal(r.detail, "DS, NSEC or RRSIG records at a TLD with no " +
	    "delegation: nowhere. DS");
});

test("An address under no delegation is orphan glue", () => {
	/* Still named by an NS record, but its TLD has lost its delegation. */
	const z = baseZone(2026122100, ["xn--p1ai.\t172800\tIN\tNS\tns.gone.",
	    "ns.gone.\t172800\tIN\tA\t192.0.2.5"].join("\n"));
	const r = check("delegation-only", z);
	assert.equal(r.verdict, "inconsistent");
	assert.equal(r.detail, "orphan glue, addresses under no delegation " +
	    "and so data of the root zone itself: ns.gone. A");
});

const DS = (tld: string, alg: number, digest: number) =>
    `${tld}.\t86400\tIN\tDS\t1 ${alg} ${digest} ` + "00".repeat(32);

test("DS algorithms are held to the reference in force on the day", () => {
	/* RSASHA1-NSEC3-SHA1: MUST NOT since RFC 9904, unmentioned before. */
	const z = baseZone(2026122100, DS("example", 7, 2));
	const r = check("ds-algorithm", z);
	assert.equal(r.verdict, "inconsistent");
	assert.match(r.detail, /MUST NOT, RFC 9904 and RFC 9905.*1 TLD, \.example$/);
	assert.equal(check("ds-algorithm", z, Date.UTC(2025, 0, 1)).verdict,
	    "consistent");
	assert.match(check("ds-algorithm", z, Date.UTC(2025, 0, 1)).detail,
	    /RFC 8624/);
	/* The limits are inclusive: RFC 9904 is in force on its day. */
	assert.equal(check("ds-algorithm", z, Date.UTC(2025, 11, 1)).verdict,
	    "inconsistent");
	assert.equal(check("ds-algorithm", z, Date.UTC(2019, 0, 1)).verdict,
	    "not checked");
	assert.equal(check("ds-algorithm", baseZone(2026122100)).verdict,
	    "consistent");
	/*
	 * A DS record's algorithm is its DNSKEY's, so it goes by the
	 * algorithm registry's signing column: RSASHA1 is MUST NOT there
	 * since RFC 9904, while 1 in the digest registry's delegation
	 * column would be SHA-1, and 5 is no digest type at all.
	 */
	const rsasha1 = baseZone(2026122100, DS("example", 5, 2));
	assert.match(check("ds-algorithm", rsasha1).detail, /^RSASHA1 \(MUST NOT/);
	const ed448 = baseZone(2026122100, DS("example", 16, 2));
	assert.equal(check("ds-algorithm", ed448).verdict, "consistent");
});

test("Codes the reference gives no level are named, not passed over", () => {
	const z = baseZone(2026122100, [DS("example", 200, 2),
	    DS("xn--p1ai", 13, 9)].join("\n"));
	const a = check("ds-algorithm", z);
	assert.equal(a.verdict, "consistent");
	assert.match(a.detail, /gives no level for .*200.*, so it is not checked$/);
	assert.match(check("ds-digest", z).detail, /no level for .*9/);
	const k = check("root-keys", baseZone(2026122100) +
	    ".\t172800\tIN\tDNSKEY\t257 3 200 AwEAAQ==");
	assert.match(k.detail, /no level for .*200/);
});

test("DS digests are held to the reference in force on the day", () => {
	const z = baseZone(2026122100, [DS("example", 13, 1),
	    DS("xn--p1ai", 13, 1)].join("\n"));
	const r = check("ds-digest", z);
	assert.equal(r.verdict, "inconsistent");
	assert.match(r.detail, /^SHA-1 .*: 2 TLDs, \.example, \.xn--p1ai$/);
	assert.equal(check("ds-digest", z, Date.UTC(2020, 0, 1)).verdict,
	    "inconsistent");
	assert.equal(check("ds-digest", z, Date.UTC(2019, 5, 10)).verdict,
	    "not checked");
});

test("The root zone's keys may be neither MUST NOT nor NOT RECOMMENDED",
    () => {
	assert.equal(check("root-keys", baseZone(2026122100) + KEY).verdict,
	    "consistent");
	const sha1 = baseZone(2026122100) + KEY.replace(" 8 ", " 5 ");
	assert.equal(check("root-keys", sha1).verdict, "inconsistent");
	assert.equal(check("root-keys", sha1, Date.UTC(2020, 0, 1)).verdict,
	    "inconsistent");
	assert.equal(check("root-keys", sha1, Date.UTC(2010, 6, 15)).verdict,
	    "not checked");
	assert.equal(check("root-keys", baseZone(2026122100)).verdict,
	    "not checked");
});

test("Summaries keep CHECKS' order, by day, worst verdict first", () => {
	/* Last month whole, and this one so far. */
	const dec = windowDays(Date.UTC(2026, 11, 21, 23, 59));
	assert.deepEqual([dec[0], dec[dec.length - 1], dec.length],
	    [20261101, 20261221, 51]);
	const jan = windowDays(Date.UTC(2027, 0, 31, 12));
	assert.deepEqual([jan[0], jan[30], jan[31], jan.length],
	    [20261201, 20261231, 20270101, 62], "across the end of a year");
	const mar = windowDays(Date.UTC(2026, 2, 1));
	assert.deepEqual([mar[0], mar.slice(-2), mar.length],
	    [20260201, [20260228, 20260301], 29], "February, and 1 March");
	const w = [20261219, 20261220, 20261221];
	const c = summarise({
		days: [
		    { day: 20261219, check: "ds-digest", verdict: "consistent", n: 2 },
		    { day: 20261219, check: "ds-digest", verdict: "inconsistent",
		    n: 1 },
		    { day: 20261220, check: "ds-digest", verdict: "not checked",
		    n: 1 },
		    { day: 20261220, check: "ds-digest", verdict: "consistent",
		    n: 1 },
		    { day: 20261101, check: "ds-digest", verdict: "bogus", n: 9 }],
		held: [{ day: 20261219, n: 3 }, { day: 20261221, n: 1 }],
		newest: [{ serial: 9, check: "ds-digest",
		    verdict: "inconsistent", detail: "SHA-1" }],
		spans: [{ check: "ds-digest", first: 4, last: 9 }],
		progress: { checked: 4, held: 5, first: 2026121900,
		    last: 2026122000 },
	}, w);
	assert.deepEqual(c.checks.map((x) => x.check.id),
	    CHECKS.map((x) => x.id));
	const d = c.checks.find((x) => x.check.id === "ds-digest")!;
	assert.deepEqual(d.counts, { "consistent": 3, "inconsistent": 1,
	    "not checked": 1 });
	assert.deepEqual(d.days.map((x) => [x.state, x.n]),
	    [["inconsistent", 3], ["consistent", 0], ["waiting", 1]]);
	assert.deepEqual([d.newest?.serial, d.first, d.last], [9, 4, 9]);
	const e = c.checks.find((x) => x.check.id === "serial")!;
	assert.deepEqual([e.newest, e.first, e.last], [null, null, null]);
	assert.deepEqual(e.days.map((x) => x.state),
	    ["waiting", "none", "waiting"]);
	assert.equal(c.progress.checked, 4);
});

test("Events say when a check starts or stops failing, not while it does",
    () => {
	const r = (check: string, verdict: Verdict, detail = "x"):
	    Result => ({ check, verdict, detail });
	assert.deepEqual(complianceEvents([r("ds-digest", "consistent")],
	    [r("ds-digest", "inconsistent", "SHA-1")]), [{ tld: ".",
	    kind: "compliance", text: "The DS digests check found something " +
	    "inconsistent: SHA-1.", short: "the DS digests check failing" }]);
	assert.deepEqual(complianceEvents([r("ds-digest", "inconsistent")],
	    [r("ds-digest", "inconsistent")]), []);
	assert.deepEqual(complianceEvents([r("ds-digest", "inconsistent")],
	    [r("ds-digest", "consistent")]).map((e) => e.short),
	    ["the DS digests check passing again"]);
	assert.deepEqual(complianceEvents([r("serial", "not checked")],
	    [r("serial", "inconsistent")]).length, 1);
	assert.deepEqual(complianceEvents([r("root-keys", "not checked")],
	    [r("root-keys", "consistent")]), [], "a first check is no news");
	assert.deepEqual(complianceEvents([r("ds-digest", "inconsistent")],
	    [r("ds-digest", "not checked")]), [],
	    "a reference not in force is no news either");
});
