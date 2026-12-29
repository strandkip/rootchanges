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
import { CHECKS, PARTIES, checkRevision, complianceEvents, serialAfter, summarise,
    type Result, type Verdict, windowDays } from "../src/compliance.ts";
import { type TrustAnchor } from "../src/dnssec.ts";
import { parseZone } from "../src/zone.ts";
import { baseZone, fullySigned, makeKeys, signedZone } from "./helpers.ts";

const NOW = Date.UTC(2026, 11, 21);
const KEY = ".\t172800\tIN\tDNSKEY\t257 3 8 AwEAAQ==";

/* The test zone's root server address is glue only if net is delegated. */
const NET = "net.\t172800\tIN\tNS\ta.gtld-servers.net.\n";

async function check(id: string, text: string, at = NOW,
    previous: number | null = 2026122000,
    anchors?: TrustAnchor[]): Promise<Result> {
	const r = (await checkRevision(2026122100, previous, at,
	    parseZone(text.replace(/\n?$/, "\n") + NET), { anchors }))
	    .find((x) => x.check === id);
	assert.ok(r !== undefined);
	return r;
}

test("Every check cites a reference, and every result names a check",
    async () => {
	for (const c of CHECKS) {
		assert.ok(c.references.length > 0 && c.references.every((r) =>
		    r.text !== ""), c.id);
		assert.ok(PARTIES.some((p) => p.id === c.party), `${c.id}'s party`);
	}
	const ids = (await checkRevision(1, null, NOW, parseZone(baseZone(1))))
	    .map((r) => r.check);
	assert.deepEqual(ids, CHECKS.map((c) => c.id));
});

test("Serials follow RFC 1982's arithmetic, wrapping included", async () => {
	assert.equal(serialAfter(2026122000, 2026122100), true);
	assert.equal(serialAfter(2026122100, 2026122100), false);
	assert.equal(serialAfter(2026122100, 2026122000), false);
	assert.equal(serialAfter(0xfffffff0, 5), true);
	assert.equal(serialAfter(5, 0xfffffff0), false);
	/* Exactly half way round is undefined, so not after. */
	assert.equal(serialAfter(0, 0x80000000), false);
	const z = baseZone(2026122100);
	assert.equal((await check("serial", z)).verdict, "consistent");
	assert.equal((await check("serial", z, NOW, 2026122200)).verdict,
	    "inconsistent");
	assert.equal((await check("serial", z, NOW, null)).verdict, "not checked");
});

test("The root zone holds only its apex, delegations and glue", async () => {
	assert.equal((await check("delegation-only", baseZone(2026122100) + KEY))
	    .verdict, "consistent");
	/* Glue: ns1.example. is named by example.'s and xn--p1ai.'s NS. */
	assert.equal((await check("delegation-only", baseZone(2026122100)))
	    .detail, "");
	/* Addresses below a cut that no NS names: not glue, but harmless. */
	for (const extra of [
		"stray.example.\t3600\tIN\tA\t192.0.2.8",
		"a.b.xn--p1ai.\t3600\tIN\tAAAA\t2001:db8::8",
		"example.\t3600\tIN\tA\t192.0.2.9",	/* at the cut */
	]) {
		const z = baseZone(2026122100, extra);
		assert.deepEqual(await check("delegation-only", z),
		    { check: "delegation-only", verdict: "consistent",
		    detail: "" }, extra);
		const r = await check("glue-in-use", z);
		assert.equal(r.verdict, "inconsistent", extra);
		assert.match(r.detail, /^addresses below a zone cut that no NS /);
	}
	for (const extra of [
		"www.example.\t3600\tIN\tTXT\t\"hello\"",	/* below a TLD */
		"example.\t3600\tIN\tTXT\t\"hello\"",	/* at a TLD */
		".\t3600\tIN\tTXT\t\"hello\"",		/* at the apex */
		".\t3600\tIN\tA\t192.0.2.1",		/* an address at the apex */
	]) {
		const r = await check("delegation-only",
		    baseZone(2026122100, extra));
		assert.equal(r.verdict, "inconsistent", extra);
		assert.match(r.detail, /^records that are neither the apex's own /);
	}
});

test("Glue is found whatever the case of the NS target", async () => {
	const z = baseZone(2026122100, "xn--p1ai.\t172800\tIN\tNS\t" +
	    "NS2.Example.\nNS2.EXAMPLE.\t172800\tIN\tA\t192.0.2.2");
	assert.deepEqual((await check("delegation-only", z)),
	    { check: "delegation-only", verdict: "consistent", detail: "" });
});

test("Every address below a cut is glue, named by some NS", async () => {
	const g = await check("glue-in-use", baseZone(2026122100));
	assert.equal(g.verdict, "consistent");
	assert.equal(g.detail, "all 3 address records below a zone cut are " +
	    "named by an NS record");
	const z = baseZone(2026122100, "stray.example.\t3600\tIN\tA\t" +
	    "192.0.2.8\nwww.example.\t3600\tIN\tTXT\t\"hello\"");
	assert.equal((await check("glue-in-use", z)).detail, "addresses below " +
	    "a zone cut that no NS record names, so not glue: stray.example. A");
	assert.equal((await check("delegation-only", z)).detail, "records " +
	    "that are neither the apex's own nor part of a delegation: " +
	    "www.example. TXT");
});

test("Every root server has an IPv4 and an IPv6 address", async () => {
	const r = await check("root-server-addresses", baseZone(2026122100));
	assert.equal(r.verdict, "inconsistent");
	assert.equal(r.detail, "missing: a.root-servers.net. AAAA, " +
	    "b.root-servers.net. A, b.root-servers.net. AAAA");
	const both = baseZone(2026122100, ["a.root-servers.net.\t518400\tIN" +
	    "\tAAAA\t2001:503:ba3e::2:30", "b.root-servers.net.\t518400\tIN" +
	    "\tA\t170.247.170.2", "b.root-servers.net.\t518400\tIN\tAAAA\t" +
	    "2801:1b8:10::b"].join("\n"));
	assert.deepEqual(await check("root-server-addresses", both),
	    { check: "root-server-addresses", verdict: "consistent",
	    detail: "all 2 name servers have both v4 and v6 addresses published" });
	/* From serial 2016102001, when the last one gained IPv6. */
	const at = async (serial: number) => (await checkRevision(serial,
	    null, NOW, parseZone(baseZone(serial)))).find((r) =>
	    r.check === "root-server-addresses")?.verdict;
	assert.equal(await at(2016102000), "not checked");
	assert.equal(await at(2016102001), "inconsistent");
});

test("A DS with no NS at its TLD is no delegation", async () => {
	const r = (await check("delegation-only", baseZone(2026122100,
	    "nowhere.\t3600\tIN\tDS\t1 13 2 " + "00".repeat(32))));
	assert.equal(r.verdict, "inconsistent");
	assert.equal(r.detail, "DS, NSEC or RRSIG records at a TLD with no " +
	    "delegation: nowhere. DS");
});

test("An address under no delegation is orphan glue", async () => {
	/* Still named by an NS record, but its TLD has lost its delegation. */
	const z = baseZone(2026122100, ["xn--p1ai.\t172800\tIN\tNS\tns.gone.",
	    "ns.gone.\t172800\tIN\tA\t192.0.2.5"].join("\n"));
	const r = (await check("delegation-only", z));
	assert.equal(r.verdict, "inconsistent");
	assert.equal(r.detail, "orphan glue, addresses under no delegation " +
	    "and so data of the root zone itself: ns.gone. A");
});

const DS = (tld: string, alg: number, digest: number) =>
    `${tld}.\t86400\tIN\tDS\t1 ${alg} ${digest} ` + "00".repeat(32);

test("DS algorithms are held to the reference in force on the day",
    async () => {
	/* RSASHA1-NSEC3-SHA1: MUST NOT since RFC 9904, unmentioned before. */
	const z = baseZone(2026122100, DS("example", 7, 2));
	const r = (await check("ds-algorithm", z));
	assert.equal(r.verdict, "inconsistent");
	assert.match(r.detail, /MUST NOT, RFC 9904 and RFC 9905.*1 TLD, \.example$/);
	assert.equal((await check("ds-algorithm", z, Date.UTC(2025, 0, 1))).verdict,
	    "consistent");
	assert.match((await check("ds-algorithm", z, Date.UTC(2025, 0, 1))).detail,
	    /RFC 8624/);
	/* The limits are inclusive: RFC 9904 is in force on its day. */
	assert.equal((await check("ds-algorithm", z, Date.UTC(2025, 11, 1))).verdict,
	    "inconsistent");
	assert.equal((await check("ds-algorithm", z, Date.UTC(2019, 0, 1))).verdict,
	    "not checked");
	assert.equal((await check("ds-algorithm", baseZone(2026122100))).verdict,
	    "consistent");
	/*
	 * A DS record's algorithm is its DNSKEY's, so it goes by the
	 * algorithm registry's signing column: RSASHA1 is MUST NOT there
	 * since RFC 9904, while 1 in the digest registry's delegation
	 * column would be SHA-1, and 5 is no digest type at all.
	 */
	const rsasha1 = baseZone(2026122100, DS("example", 5, 2));
	assert.match((await check("ds-algorithm", rsasha1)).detail,
	    /^RSASHA1 \(MUST NOT/);
	const ed448 = baseZone(2026122100, DS("example", 16, 2));
	assert.equal((await check("ds-algorithm", ed448)).verdict, "consistent");
});

test("Codes the reference gives no level are named, not passed over",
    async () => {
	const z = baseZone(2026122100, [DS("example", 200, 2),
	    DS("xn--p1ai", 13, 9)].join("\n"));
	const a = (await check("ds-algorithm", z));
	assert.equal(a.verdict, "consistent");
	assert.match(a.detail, /gives no level for .*200.*, so it is not checked$/);
	assert.match((await check("ds-digest", z)).detail, /no level for .*9/);
	const k = await check("ksk-algorithm", baseZone(2026122100) +
	    ".\t172800\tIN\tDNSKEY\t257 3 200 AwEAAQ==");
	assert.match(k.detail, /no level for .*200/);
});

test("DS digests are held to the reference in force on the day", async () => {
	const z = baseZone(2026122100, [DS("example", 13, 1),
	    DS("xn--p1ai", 13, 1)].join("\n"));
	const r = (await check("ds-digest", z));
	assert.equal(r.verdict, "inconsistent");
	assert.match(r.detail, /^SHA-1 .*: 2 TLDs, \.example, \.xn--p1ai$/);
	assert.equal((await check("ds-digest", z, Date.UTC(2020, 0, 1))).verdict,
	    "inconsistent");
	assert.equal((await check("ds-digest", z, Date.UTC(2019, 5, 10))).verdict,
	    "not checked");
});

test("The root zone's KSKs and ZSKs are checked apart", async () => {
	assert.equal((await check("ksk-algorithm", baseZone(2026122100) +
	    KEY)).verdict, "consistent");
	const sha1 = baseZone(2026122100) + KEY.replace(" 8 ", " 5 ");
	assert.equal((await check("ksk-algorithm", sha1)).verdict,
	    "inconsistent");
	assert.equal((await check("ksk-algorithm", sha1,
	    Date.UTC(2020, 0, 1))).verdict, "inconsistent");
	assert.equal((await check("ksk-algorithm", sha1,
	    Date.UTC(2010, 6, 15))).verdict, "not checked");
	assert.equal((await check("ksk-algorithm", baseZone(2026122100)))
	    .verdict, "not checked");
	/* A KSK has the SEP flag; a ZSK has not, and is judged alone. */
	assert.equal((await check("zsk-algorithm", sha1)).detail,
	    "the root zone had no ZSK");
	const zsk = baseZone(2026122100) + KEY.replace("257 3 8", "256 3 5");
	assert.equal((await check("zsk-algorithm", zsk)).verdict,
	    "inconsistent");
	assert.equal((await check("ksk-algorithm", zsk)).verdict,
	    "not checked");
});

test("ZONEMD is checked where there is one to check", async () => {
	const keys = await makeKeys();
	const zonemd = async (text: string) => (await checkRevision(2026122100,
	    null, NOW, parseZone(text))).find((r) => r.check === "zonemd");
	const z = await signedZone(2026122100, keys);
	assert.equal((await zonemd(z))?.verdict, "consistent");
	const changed = z.replace("192.0.2.1", "192.0.2.99");
	assert.deepEqual(await zonemd(changed), { check: "zonemd",
	    verdict: "inconsistent", detail: "ZONEMD digest does not match" });
	assert.equal((await zonemd(baseZone(2026122100)))?.detail,
	    "the root zone had no ZONEMD");
	const hidden = z.replace(/(ZONEMD\t\d+ 1) 1 /, "$1 240 ");
	assert.equal((await zonemd(hidden))?.verdict, "not checked");
});

test("Every signature verifies, the KSK's and the ZSK's apart", async () => {
	const keys = await makeKeys();
	for (const z of [await signedZone(2026122100, keys),
	    await fullySigned(2026122100, keys)]) {
		const k = await check("ksk-signatures", z, NOW, 2026122000,
		    keys.anchors);
		assert.deepEqual(k, { check: "ksk-signatures",
		    verdict: "consistent", detail: "the one signature over the " +
		    "DNSKEY RRset verifies" });
	}
	const z = await fullySigned(2026122100, keys);
	assert.equal((await check("zsk-signatures", z, NOW, 2026122000,
	    keys.anchors)).verdict, "consistent");
	/* A signature taken out, over a DS and over the DNSKEY RRset. */
	const without = (what: string) => z.split("\n").filter((l) =>
	    !l.includes(what)).join("\n");
	assert.equal((await check("zsk-signatures", without("\tRRSIG\tDS "),
	    NOW, 2026122000, keys.anchors)).detail,
	    "no signature over example. DS");
	assert.match((await check("ksk-signatures", without(
	    "\tRRSIG\tDNSKEY "), NOW, 2026122000, keys.anchors)).detail,
	    /no signature over \. DNSKEY/);
	/* A DS changed after signing: the ZSK's work, not the KSK's. */
	const bad = z.replace("12345 13 2", "12346 13 2");
	const zr = await check("zsk-signatures", bad, NOW, 2026122000,
	    keys.anchors);
	assert.equal(zr.verdict, "inconsistent");
	assert.equal(zr.detail, "1 that does not verify: example. DS");
	assert.equal((await check("ksk-signatures", bad, NOW, 2026122000,
	    keys.anchors)).verdict, "consistent");
	/* The DNSKEY RRset's signature broken: the KSK's, not the ZSK's. */
	const ksk = z.split("\n").map((l) => !l.includes("\tRRSIG\tDNSKEY") ?
	    l : l.slice(0, -10) + (l.at(-10) === "A" ? "B" : "A") +
	    l.slice(-9)).join("\n");
	assert.notEqual(ksk, z);
	const kr = await check("ksk-signatures", ksk, NOW, 2026122000,
	    keys.anchors);
	assert.equal(kr.verdict, "inconsistent");
	assert.equal(kr.detail, "none verifies with a key a root trust " +
	    "anchor names; 1 that does not verify: . DNSKEY");
	assert.equal((await check("zsk-signatures", ksk, NOW, 2026122000,
	    keys.anchors)).verdict, "consistent");
	/* Keys no trust anchor names. */
	assert.equal((await check("ksk-signatures", z)).detail, "none " +
	    "verifies with a key a root trust anchor names");
	assert.equal((await check("zsk-signatures", baseZone(2026122100)))
	    .detail, "the root zone was not signed");
});

/* NSEC lines for the test zone's names, NET's included. */
const NSECS = [
	".\t86400\tIN\tNSEC\texample. NS SOA NSEC",
	"example.\t86400\tIN\tNSEC\tnet. NS DS NSEC",
	"net.\t86400\tIN\tNSEC\txn--p1ai. NS NSEC",
	"xn--p1ai.\t86400\tIN\tNSEC\t. NS NSEC",
];

test("The NSEC chain is complete, with the types at each name", async () => {
	const z = baseZone(2026122100, NSECS.join("\n"));
	assert.deepEqual(await check("nsec", z), { check: "nsec",
	    verdict: "consistent", detail: "4 names, one chain" });
	/* The next name is compared without regard to case. */
	assert.equal((await check("nsec", z.replace("\tnet. NS DS",
	    "\tNET. NS DS"))).verdict, "consistent");
	assert.equal((await check("nsec", baseZone(2026122100,
	    NSECS.filter((_, i) => i !== 2).join("\n")))).detail,
	    "names with no NSEC: net.");
	assert.equal((await check("nsec", z.replace("NS DS NSEC", "NS NSEC"))
	    ).detail, "NSEC records whose types are not those at their name: " +
	    "example.");
	assert.equal((await check("nsec", z.replace("\t. NS NSEC",
	    "\texample. NS NSEC"))).detail, "NSEC records that do not point " +
	    "to the next name: xn--p1ai.");
	assert.equal((await check("nsec", baseZone(2026122100))).verdict,
	    "not checked");
});

test("Glue is held to the DNS's first answer after the revision",
    async () => {
	/* An address no NS names is not glue, and not held to the DNS. */
	const stray = "stray.example.\t3600\tIN\tA\t192.0.2.8";
	const glue = async (lookups: Map<string, string[]> | null) =>
	    (await checkRevision(2026122100, null, NOW,
	    parseZone(baseZone(2026122100, stray) + NET), { lookups }))
	    .find((r) => r.check === "glue-dns");
	/* The test zone's glue: ns1.example, both kinds; a.root-servers.net. */
	assert.deepEqual(await glue(null), { check: "glue-dns",
	    verdict: "not checked", detail: "no answered lookup of its name " +
	    "servers, made for it or within two days after it" });
	assert.deepEqual(await glue(new Map([["ns1.example", ["192.0.2.1",
	    "2001:db8::1"]], ["a.root-servers.net", ["198.41.0.4"]]])),
	    { check: "glue-dns", verdict: "consistent", detail: "the glue for " +
	    "all 2 name servers looked up is in the DNS" });
	assert.equal((await glue(new Map([["stray.example", []]])))?.verdict,
	    "not checked");
	assert.deepEqual(await glue(new Map([["ns1.example", ["192.0.2.1",
	    "192.0.2.2"]]])), { check: "glue-dns", verdict: "inconsistent",
	    detail: "glue the DNS does not give: ns1.example. 2001:db8::1; " +
	    "addresses the DNS gives with no glue for them: ns1.example. " +
	    "192.0.2.2; 1 name server was not looked up, so not checked" });
	/* A name the DNS says does not exist has no addresses. */
	assert.equal((await glue(new Map([["a.root-servers.net", []]])))
	    ?.verdict, "inconsistent");
});

test("Delegations are held to IANA's root zone database", async () => {
	const tld = (name: string, status = "active") => ({ name, status,
	    type: "generic" });
	const db = (generated: number, ...tlds: ReturnType<typeof tld>[]) =>
	    ({ generated, tlds });
	const iana = async (z: string, d: ReturnType<typeof db> | null,
	    at = NOW) => (await checkRevision(2026122100, null, at,
	    parseZone(z + NET), { db: d })).filter((r) =>
	    ["iana-db", "reserved-names"].includes(r.check));
	const z = baseZone(2026122100);
	const later = Date.UTC(2026, 11, 22);
	assert.deepEqual((await iana(z, null)).map((r) => r.detail), [
	    "IANA's root zone database has not been fetched yet",
	    "IANA's root zone database has not been fetched yet"]);
	/* Retired TLDs stay listed, so any status will do. */
	const all = db(later, tld("example", "retired"), tld("net"),
	    tld("xn--p1ai"), tld("test", "reserved"));
	assert.deepEqual(await iana(z, all), [{ check: "iana-db",
	    verdict: "consistent", detail: "all 3 delegated TLDs are in IANA's " +
	    "root zone database as generated on 2026-12-22" },
	    { check: "reserved-names", verdict: "consistent", detail: "none of " +
	    "the 1 names reserved in IANA's root zone database as generated " +
	    "on 2026-12-22 is delegated" }]);
	const short = db(later, tld("net"), tld("example", "reserved"));
	assert.deepEqual(await iana(z, short), [{ check: "iana-db",
	    verdict: "inconsistent", detail: "delegated but not in IANA's " +
	    "root zone database as generated on 2026-12-22: .xn--p1ai" },
	    { check: "reserved-names", verdict: "inconsistent",
	    detail: "delegated, though reserved in IANA's root zone database " +
	    "as generated on 2026-12-22: .example" }]);
	/* A database older than the revision may just not have it yet. */
	const older = await iana(z, { ...short, generated: Date.UTC(2026, 11,
	    18) });
	assert.equal(older[0].verdict, "not checked");
	assert.match(older[0].detail, /which is older than this revision: /);
	assert.equal(older[1].verdict, "inconsistent");
});

test("Summaries keep CHECKS' order, by day, worst verdict first", async () => {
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
    async () => {
	const r = (check: string, verdict: Verdict, detail = "x"):
	    Result => ({ check, verdict, detail });
	assert.deepEqual(complianceEvents([r("ds-digest", "consistent")],
	    [r("ds-digest", "inconsistent", "SHA-1")]), [{ tld: ".",
	    kind: "compliance", text: "The DS digests check found something " +
	    "inconsistent in a TLD manager's data: SHA-1.", short: "the DS digests check failing" }]);
	assert.deepEqual(complianceEvents([r("ds-digest", "inconsistent")],
	    [r("ds-digest", "inconsistent")]), []);
	assert.deepEqual(complianceEvents([r("ds-digest", "inconsistent")],
	    [r("ds-digest", "consistent")]).map((e) => e.short),
	    ["the DS digests check passing again"]);
	assert.deepEqual(complianceEvents([r("serial", "not checked")],
	    [r("serial", "inconsistent")]).length, 1);
	assert.deepEqual(complianceEvents([r("ksk-algorithm", "not checked")],
	    [r("ksk-algorithm", "consistent")]), [], "a first check is no news");
	assert.deepEqual(complianceEvents([r("ds-digest", "inconsistent")],
	    [r("ds-digest", "not checked")]), [],
	    "a reference not in force is no news either");
});
