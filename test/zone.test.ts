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

/* Reading master files. */

import assert from "node:assert/strict";
import { test } from "node:test";
import { ZoneError, nameText, parseName } from "../src/name.ts";
import { MAX_RECORDS, parseZone, rrWire, soaSerial } from "../src/zone.ts";
import { name } from "./helpers.ts";

const hexOf = (b: Uint8Array) => Buffer.from(b).toString("hex");

test("IANA's layout: tabs, absolute names, one record a line", () => {
	const rrs = parseZone(".\t86400\tIN\tSOA\ta.root-servers.net. " +
	    "nstld.verisign-grs.com. 2026121900 1800 900 604800 86400\n" +
	    "nl.\t172800\tIN\tNS\tns1.dns.nl.\n");
	assert.equal(rrs.length, 2);
	assert.equal(soaSerial(rrs), 2026121900);
	assert.equal(nameText(rrs[1].owner), "nl.");
	assert.equal(rrs[1].ttl, 172800);
	assert.equal(hexOf(rrs[1].rdata), "036e733103646e73026e6c00");
});

test("$ORIGIN, $TTL, @, relative names, blank owners, parentheses", () => {
	const rrs = parseZone([
		"$ORIGIN example.",
		"$TTL 1h",
		"@ IN SOA ns1 admin ( 1 ; serial",
		"    2h 3m 4w 5d )",
		"  NS ns1",
		"ns1 300 A 192.0.2.1",
		"    AAAA 2001:db8::1 ; the same owner",
		"sub.example.org. IN 60 TXT \"a \\\"quoted\\\" (string)\" b",
	].join("\n"));
	assert.equal(rrs.length, 5);
	assert.equal(nameText(rrs[0].owner), "example.");
	assert.equal(rrs[0].ttl, 3600);
	assert.equal(nameText(rrs[1].owner), "example.");
	assert.equal(nameText(rrs[3].owner), "ns1.example.");
	assert.equal(rrs[2].ttl, 300);
	assert.equal(rrs[3].ttl, 3600,
	    "$TTL, not the last TTL given (RFC 2308 section 4, and BIND)");
	assert.equal(rrs[4].ttl, 60);
	assert.equal(hexOf(rrs[3].rdata), "20010db8000000000000000000000001");
	assert.equal(new TextDecoder().decode(rrs[4].rdata.subarray(1,
	    1 + rrs[4].rdata[0])),
	    "a \"quoted\" (string)");
	const soa = rrs[0].rdata;
	assert.equal(hexOf(soa.subarray(soa.length - 16)),
	    "00001c20000000b40024ea0000069780");
});

test("With no $TTL, the last TTL carries on", () => {
	const rrs = parseZone("example. 300 IN NS ns1.example.\n" +
	    "  NS ns2.example.\n");
	assert.equal(rrs[1].ttl, 300);
});

test("An SOA with no TTL before any takes its MINIMUM, as BIND does", () => {
	const rrs = parseZone([
		"; as IANA's corpus has the root zone in 2010",
		". IN SOA a.example. b.example. ( 1 1800 900 604800 86400 )",
		"$TTL 518400",
		". NS a.example.",
		"a.example. 60 A 192.0.2.1",
		"$TTL 172800",
		"example. NS a.example.",
	].join("\n"));
	assert.deepEqual(rrs.map((rr) => rr.ttl),
	    [86400, 518400, 60, 172800]);
	assert.throws(() => parseZone(". NS a.example.\n"),
	    /no TTL and no \$TTL/, "only an SOA may do without");
});

test("Names and RDATA names are lowercased, escapes understood", () => {
	const rrs = parseZone("EXAMPLE. 1 IN NS NS1.Example.\n" +
	    "a\\.b.example. 1 IN MX 10 MAIL.example.\n" +
	    "\\065.example. 1 IN A 192.0.2.1\n");
	assert.deepEqual(rrs[0].owner, name("example."));
	assert.equal(hexOf(rrs[0].rdata), "036e7331076578616d706c6500");
	assert.equal(rrs[1].owner.length, 2);
	assert.equal(nameText(rrs[1].owner), "a\\.b.example.");
	assert.equal(nameText(rrs[2].owner), "a.example.");
});

test("NSEC keeps its next name's case (RFC 6840 section 5.1)", () => {
	const [rr] = parseZone("a. 1 IN NSEC B. NS RRSIG NSEC\n");
	assert.equal(hexOf(rr.rdata.subarray(0, 3)), "014200");
	assert.equal(hexOf(rr.rdata.subarray(3)), "0006200000000003");
});

test("RFC 3597's generic form", () => {
	const [a, b] = parseZone("x. 1 IN TYPE65534 \\# 3 abcdef\n" +
	    "y. 1 IN A \\# 4 c0000201\n");
	assert.equal(a.type, 65534);
	assert.equal(hexOf(a.rdata), "abcdef");
	assert.equal(hexOf(b.rdata), "c0000201");
	assert.throws(() => parseZone("x. 1 IN TYPE65534 \\# 4 abcdef\n"),
	    ZoneError);
});

test("DS, DNSKEY, RRSIG and ZONEMD, split across tokens", () => {
	const rrs = parseZone([
		"nl. 86400 IN DS 34112 8 2 3c8b0a4b52e8eb1e (",
		"    9e2ea40fa7d4de43e75c3e0b54b43aa1c2bd17a3fe6f6e6e )",
		". 172800 IN DNSKEY 256 3 8 ( AwEA",
		"    AQAB )",
		". 86400 IN RRSIG SOA 8 0 86400 20270101000000 20261201000000 " +
		    "8763 . AAEC",
		". 86400 IN ZONEMD 2026121900 1 1 ( 00 11 )",
	].join("\n"));
	assert.equal(rrs[0].rdata.length, 4 + 32);
	assert.equal(hexOf(rrs[1].rdata), "01000308030100010001");
	const sig = rrs[2].rdata;
	assert.equal(hexOf(sig.subarray(0, 4)), "00060800");
	assert.equal(((sig[8] << 24) >>> 0) + (sig[9] << 16) + (sig[10] << 8) +
	    sig[11], Date.UTC(2027, 0, 1) / 1000);
	assert.equal(hexOf(rrs[3].rdata), "78c42aac01010011");
});

test("rrWire is the canonical wire form", () => {
	const [rr] = parseZone("Nl. 60 IN A 192.0.2.1\n");
	assert.equal(hexOf(rrWire(rr)), "026e6c00000100010000003c0004c0000201");
});

test("Malformed input is refused with ZoneError and its line", () => {
	const bad = [
		"x. 1 IN A 192.0.2.256",
		"x. 1 IN AAAA 2001:db8::1::2",
		"x. 1 IN NS",
		"x. 1 IN BOGUS foo",
		"x. 1 IN A ( 192.0.2.1",
		"x. 1 IN A 192.0.2.1 )",
		"$INCLUDE other.zone",
		"$GENERATE 1-2 x A 192.0.2.$",
		"x. IN A 192.0.2.1",
		"x. 1 IN TXT \"unterminated",
		"x. 1 IN DS 1 8 2 abc",
		"x. 1 IN DNSKEY 256 3 8 not*base64",
		"x. 1 IN HINFO a",
		"x..y. 1 IN A 192.0.2.1",
		`${"a".repeat(64)}. 1 IN A 192.0.2.1`,
		`${"a.".repeat(128)} 1 IN A 192.0.2.1`,
		"x. 1 IN WKS 1 2",
	];
	for (const z of bad)
		assert.throws(() => parseZone(z + "\n"), ZoneError, z);
	assert.throws(() => parseZone("\n\nx. 1 IN A 1.2.3\n"), /line 3/);
});

test("parseName", () => {
	assert.deepEqual(parseName(".", name("x.")), []);
	assert.deepEqual(parseName("@", name("x.")), name("x."));
	assert.deepEqual(parseName("a", name("x.")), name("a.x."));
	assert.equal(nameText(parseName("a\\032b.", [])), "a\\032b.");
	assert.throws(() => parseName("a\\256.", []), ZoneError);
});

test("A zone with too many records, or fields in one, is refused", () => {
	const soa = ". 1 IN SOA a. b. 1 1 1 1 1\n";
	const a = "a. 1 IN A 192.0.2.1\n";
	assert.equal(parseZone(soa + a.repeat(MAX_RECORDS - 1)).length,
	    MAX_RECORDS);
	assert.throws(() => parseZone(soa + a.repeat(MAX_RECORDS)),
	    /more than 200000 records/);
	assert.throws(() => parseZone(soa + "a. 1 IN TXT (" + " x\n"
	    .repeat(20000)), /line 2: more than 10000 fields/);
});
