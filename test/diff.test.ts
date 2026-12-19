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

/* What changed between two revisions, and how it is said. */

import assert from "node:assert/strict";
import { test } from "node:test";
import { diffZones, fullDiff } from "../src/diff.ts";
import { rrText } from "../src/present.ts";
import { parseZone } from "../src/zone.ts";

const SOA = (serial: number, refresh = 1800) =>
    `.\t86400\tIN\tSOA\ta.root-servers.net. nstld.verisign-grs.com. ` +
    `${serial} ${refresh} 900 604800 86400`;

/* A small root: the apex, two root servers, and some TLDs. */
function zone(serial: number, extra: string[] = [], drop: RegExp[] = [],
    refresh = 1800): string {
	const lines = [
		SOA(serial, refresh),
		".\t518400\tIN\tNS\ta.root-servers.net.",
		".\t518400\tIN\tNS\tb.root-servers.net.",
		".\t172800\tIN\tDNSKEY\t256 3 8 AwEAAQ==",
		".\t172800\tIN\tDNSKEY\t257 3 8 AwEAAg==",
		`.\t86400\tIN\tZONEMD\t${serial} 1 1 ${"ab".repeat(48)}`,
		`.\t86400\tIN\tRRSIG\tSOA 8 0 86400 20270101000000 20261219000000 8763 . ${btoa(String(serial))}`,
		".\t86400\tIN\tNSEC\texample. NS SOA RRSIG NSEC DNSKEY ZONEMD",
		"example.\t172800\tIN\tNS\tns1.example.",
		"example.\t172800\tIN\tNS\tns2.example.net.",
		"example.\t86400\tIN\tDS\t12345 13 2 " + "01".repeat(32),
		"ns1.example.\t172800\tIN\tA\t192.0.2.1",
		"ns1.example.\t172800\tIN\tAAAA\t2001:db8::1",
		"xn--p1ai.\t172800\tIN\tNS\tns1.example.",
		"plain.\t172800\tIN\tNS\tns.plain.",
		"ns.plain.\t172800\tIN\tA\t192.0.2.9",
		"a.root-servers.net.\t518400\tIN\tA\t198.41.0.4",
		"b.root-servers.net.\t518400\tIN\tAAAA\t2801:1b8:10::b",
	];
	return [...lines.filter((l) => !drop.some((r) => r.test(l))),
	    ...extra].join("\n") + "\n";
}

const diff = (a: string, b: string) => diffZones(parseZone(a),
    parseZone(b));
const said = (a: string, b: string) => diff(a, b).lines.map((l) =>
    `${l.tld}: ${l.text}`);

test("A revision with only signatures and the serial changed says nothing", () => {
	const d = diff(zone(2026121900), zone(2026121901));
	assert.deepEqual(d.lines, []);
	assert.equal(d.tlds, 3);
	assert.deepEqual(d.rrsig, { added: 1, removed: 1 });
	assert.deepEqual(d.nsec, { added: 0, removed: 0 });
	/* The SOA, ZONEMD and RRSIG each changed. */
	assert.equal(d.added.length, 3);
	assert.equal(d.removed.length, 3);
});

test("TLDs added and removed are one line each", () => {
	assert.deepEqual(said(zone(1), zone(2, [
		"new.\t172800\tIN\tNS\tns1.example.",
		"new.\t172800\tIN\tNS\tns2.example.",
		"xn--80ao21a.\t172800\tIN\tNS\tns1.example.",
		"xn--80ao21a.\t86400\tIN\tDS\t2371 8 2 " + "02".repeat(32),
	], [/^plain\./, /^ns\.plain\./])), [
		"new: TLD added: NS ns1.example, ns2.example; unsigned.",
		"plain: TLD removed.",
		"xn--80ao21a: TLD added: NS ns1.example; " +
		    "DS 2371 8 2 (RSASHA256, SHA-256).",
	]);
});

test("Name servers and glue are said per TLD, glue per host", () => {
	assert.deepEqual(said(zone(1), zone(2, [
		"example.\t172800\tIN\tNS\tns3.example.",
		"ns3.example.\t172800\tIN\tA\t192.0.2.3",
		"ns1.example.\t172800\tIN\tA\t192.0.2.11",
	], [/^example\.\t172800\tIN\tNS\tns2/, /^ns1\.example\.\t172800\tIN\tA\t/,
	    /AAAA\t2001:db8::1$/])), [
		"example: NS ns3.example added; NS ns2.example.net removed; " +
		    "glue ns1.example: 192.0.2.11 added, 192.0.2.1 and " +
		    "2001:db8::1 removed; glue ns3.example: 192.0.2.3 added.",
	]);
});

test("The root servers' glue belongs to the apex", () => {
	assert.deepEqual(said(zone(1), zone(2, [
		"b.root-servers.net.\t518400\tIN\tA\t170.247.170.2",
	])), [".: glue b.root-servers.net: 170.247.170.2 added."]);
});

test("DS changes say when a TLD becomes signed or unsigned, or rolls algorithm", () => {
	const ds = (tag: number, alg: number, dt: number) =>
	    `example.\t86400\tIN\tDS\t${tag} ${alg} ${dt} ` + "03".repeat(32);
	const unsigned = zone(1, [], [/\tDS\t/]);
	assert.deepEqual(said(unsigned, zone(2)), ["example: DS added: 12345 " +
	    "13 2 (ECDSAP256SHA256, SHA-256), now signed."]);
	assert.deepEqual(said(zone(1), unsigned), ["example: DS removed: 12345 " +
	    "13 2 (ECDSAP256SHA256, SHA-256), now unsigned."]);
	assert.deepEqual(said(zone(1), zone(2, [ds(54321, 13, 2)])),
	    ["example: DS added: 54321 13 2 (ECDSAP256SHA256, SHA-256)."]);
	assert.deepEqual(said(zone(1), zone(2, [ds(7, 15, 2)], [/\tDS\t/])),
	    ["example: DS added: 7 15 2 (ED25519, SHA-256); DS removed: 12345 " +
	    "13 2 (ECDSAP256SHA256, SHA-256); DS algorithms now ED25519, " +
	    "were ECDSAP256SHA256."]);
	assert.deepEqual(said(zone(1), zone(2, [ds(8, 99, 9)])),
	    ["example: DS added: 8 99 9 (algorithm 99, digest 9); DS " +
	    "algorithms now ECDSAP256SHA256 and algorithm 99, were " +
	    "ECDSAP256SHA256."]);
});

test("The apex: keys, revocations, SOA fields and ZONEMD parameters", () => {
	/* 257 with REVOKE set is 385. */
	assert.deepEqual(said(zone(1), zone(2, [
		".\t172800\tIN\tDNSKEY\t385 3 8 AwEAAg==",
		".\t172800\tIN\tDNSKEY\t257 3 13 AwEAAw==",
		`.\t86400\tIN\tZONEMD\t2 1 2 ${"cd".repeat(64)}`,
	], [/DNSKEY\t257 3 8/, /DNSKEY\t256/], 3600)), [
		".: SOA refresh 1800 to 3600; DNSKEY 1804 revoked, now tag " +
		    "1932; DNSKEY added: 1810 (KSK, ECDSAP256SHA256); DNSKEY " +
		    "removed: 1802 (ZSK, RSASHA256); ZONEMD scheme 1 hash 2 added.",
	]);
});

test("TTL changes and other types are said too", () => {
	assert.deepEqual(said(zone(1, ["example.\t3600\tIN\tTXT\t\"a\""]),
	    zone(2, [
		"example.\t3600\tIN\tTXT\t\"b\"",
		"x.example.\t3600\tIN\tMX\t10 mx.example.",
	], [/^ns\.plain/]).replace(/^plain\.\t172800/m, "plain.\t86400")
	    .concat("ns.plain.\t86400\tIN\tA\t192.0.2.9\n")), [
		"example: TXT added: \"b\"; TXT removed: \"a\"; MX at " +
		    "x.example added: 10 mx.example.",
		"plain: NS TTL 172800 to 86400; ns.plain A TTL 172800 to 86400.",
	]);
});

test("The full diff lists every record, removals first, in canonical order", () => {
	const d = diff(zone(1), zone(2, ["new.\t172800\tIN\tNS\tns1.example."]));
	const text = fullDiff(1, 2, d, rrText);
	const lines = text.split("\n");
	assert.equal(lines[0], "; The root zone from 1 to 2: 3 records " +
	    "removed, 4 added.");
	assert.deepEqual(lines.slice(2, 6), [
		"-.\t86400\tIN\tSOA\ta.root-servers.net. nstld.verisign-grs.com. " +
		    "1 1800 900 604800 86400",
		"+.\t86400\tIN\tSOA\ta.root-servers.net. nstld.verisign-grs.com. " +
		    "2 1800 900 604800 86400",
		"-.\t86400\tIN\tRRSIG\tSOA 8 0 86400 20270101000000 " +
		    "20261219000000 8763 . MQ==",
		"+.\t86400\tIN\tRRSIG\tSOA 8 0 86400 20270101000000 " +
		    "20261219000000 8763 . Mg==",
	]);
	assert.equal(lines.at(-2), "+new.\t172800\tIN\tNS\tns1.example.");
	assert.equal(lines.at(-1), "");
});

test("Owner names are lowercased, so case alone is no change", () => {
	assert.deepEqual(said(zone(1), zone(2).replace("example.\t86400\tIN\tDS",
	    "EXAMPLE.\t86400\tIN\tDS")), []);
});

test("A TTL change alone is a record removed and added in the full diff", () => {
	const d = diff(zone(1), zone(1).replace("plain.\t172800", "plain.\t86400"));
	const text = fullDiff(1, 1, d, rrText).split("\n");
	assert.deepEqual(text.slice(2, 4), ["-plain.\t172800\tIN\tNS\tns.plain.",
	    "+plain.\t86400\tIN\tNS\tns.plain."]);
	assert.deepEqual(d.lines, [{ tld: "plain",
	    text: "NS TTL 172800 to 86400." }]);
});

test("Name servers below a TLD are not a TLD added", () => {
	assert.deepEqual(said(zone(1), zone(2, [
		"sub.example.\t172800\tIN\tNS\tns.sub.example.",
	])), ["example: NS at sub.example added: ns.sub.example."]);
});

test("A record given twice is counted once", () => {
	const twice = zone(2, ["new.\t172800\tIN\tNS\tns1.example.",
	    "new.\t172800\tIN\tNS\tns1.example."]);
	assert.equal(diff(zone(1), twice).added.filter((r) => r.type === 2)
	    .length, 1);
});
