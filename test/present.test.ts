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

/* Records in presentation format. */

import assert from "node:assert/strict";
import { test } from "node:test";
import { ipv6, rdataText, rrText } from "../src/present.ts";
import { parseZone } from "../src/zone.ts";

/* Lines from the root zone, serial 2026121900, as IANA served it. */
const REAL = [
	".\t\t\t86400\tIN\tSOA\ta.root-servers.net. nstld.verisign-grs.com" +
	    ". 2026121900 1800 900 604800 86400",
	".\t\t\t86400\tIN\tZONEMD\t2026121900 1 1 F32097E057CA500F78BF8513" +
	    "7674FBBC0C0DDBB28FCC59E7802470C6954CD764221F7C7021C95AA36D9A6C3E3" +
	    "6E3BA9F",
	".\t\t\t518400\tIN\tNS\ta.root-servers.net.",
	"a.nic.aaa.\t\t172800\tIN\tA\t37.209.192.9",
	"aaa.\t\t\t86400\tIN\tDS\t62303 13 2 B81CE4C58E8407062D58A82275212" +
	    "25406030703276745A1E5EA957D31968BA6",
	".\t\t\t172800\tIN\tDNSKEY\t256 3 8 AwEAAcorNxNc9t0ue1ZenPjVMRujlQ" +
	    "2YLBJ0pR/4XMjHby9vr03cRxFSKnWpxeg5PL384D9VeqdS1bjrGyTsHtoagzI3NiX" +
	    "Fd8sjHMOnZxu5pp/+UBIg7tasYgVMMdUiM1Yu/c+t30d1Qw/v6NYLNnOnywTu6HuU" +
	    "h7Y1sZRq/GZcrxLENXHQoyKpOrOr8R3+qd6wK69IKB80ZBZtkX9rdEqKJk+yYXjEZ" +
	    "zZ0zkAFthmNgCreAoU9PVlU66dyOsaLjf3wKUlUm9SNOKs+tK6LuSmRbK6+1T/tPa" +
	    "RaMBSEuv2G6vXfnJ1uyMbGvtpRn/YDcvTjrp6DzE6XyF44QdwJ3oKx4ek=",
	".\t\t\t86400\tIN\tRRSIG\tSOA 8 0 86400 20270101050000 20261219040" +
	    "000 8763 . hwC3C7HEcBJt55vTNGYe6NNk7vwW8JmG8TtIn4aTorP2Y7ccbxtA5D" +
	    "M9PjI1ybLwqXs8/UY/NhhXFcgD1CDt8XmEEpp02EBM1q4YxOYjq2U4izNJKfBmnFA" +
	    "95CUbN5aTQbR/bA614OB2blzv2tLsFupd4J6jd4cssxMEYzCkSnVEaghIpK4DeCzT" +
	    "nloVjIZXszO0ZPuwNN9Bb4Lr0rUflLH5tjlHicIoEtSbuJ/BY+ZjJDd936GtHwdmz" +
	    "7j7d3kz08UOaY+ylyS8vgqnLAc8CQcowK57WEow64jLeuZWBmJoles5nSAeKE54sy" +
	    "yAs6wJzc6JAchISD0pzeXLYYCM0Q==",
	".\t\t\t86400\tIN\tNSEC\taaa. NS SOA RRSIG NSEC DNSKEY ZONEMD",
];

const one = (line: string) => parseZone(line + "\n")[0];
const squeeze = (s: string) => s.split(/\s+/).join(" ");

test("The root zone's types read back as IANA wrote them", () => {
	for (const line of REAL)
		assert.equal(squeeze(rrText(one(line))), squeeze(line));
});

test("AAAA is written as RFC 5952 has it", () => {
	assert.equal(rrText(one("b.nic.aaa. 172800 IN AAAA " +
	    "2001:dcd:2:0:0:0:0:9")), "b.nic.aaa.\t172800\tIN\tAAAA\t2001:dcd:2::9");
	const b = (s: string) => Uint8Array.from(s.match(/../g)!.map((x) =>
	    parseInt(x, 16)));
	assert.equal(ipv6(b("00000000000000000000000000000001")), "::1");
	assert.equal(ipv6(b("20010db8000000010000000000000001")),
	    "2001:db8:0:1::1");
	/* One zero group alone is not shortened; the first longest run is. */
	assert.equal(ipv6(b("20010db8000100000001000100010001")),
	    "2001:db8:1:0:1:1:1:1");
	assert.equal(ipv6(b("20010000000000010000000000000001")),
	    "2001:0:0:1::1");
	assert.equal(ipv6(b("20010000000000010000000000010001")),
	    "2001::1:0:0:1:1");
});

test("Other types, and RDATA that does not parse, are generic", () => {
	assert.equal(rrText(one("x. 60 IN TXT \"a\\\"b\" c")),
	    "x.\t60\tIN\tTXT\t\"a\\\"b\" \"c\"");
	assert.equal(rrText(one("x. 60 IN MX 10 Mail.X.")),
	    "x.\t60\tIN\tMX\t10 mail.x.");
	assert.equal(rrText(one("x. 60 IN TYPE65534 \\# 3 0A0B0C")),
	    "x.\t60\tIN\tTYPE65534\t\\# 3 0A0B0C");
	assert.equal(rdataText(1, Uint8Array.of(1, 2, 3)), "\\# 3 010203");
	assert.equal(rdataText(2, Uint8Array.of(3, 0x61)), "\\# 2 0361");
	assert.equal(rdataText(2, Uint8Array.of(0, 0)), "\\# 2 0000");
	const long = Uint8Array.from([64, ...new Array(64).fill(0x61), 0]);
	assert.match(rdataText(2, long), /^\\# 66 40/);
	const ok = Uint8Array.from([63, ...new Array(63).fill(0x61), 0]);
	assert.equal(rdataText(2, ok), "a".repeat(63) + ".");
	assert.equal(rdataText(47, Uint8Array.of(0, 0, 2, 1)), "\\# 4 00000201");
	assert.equal(rdataText(16, new Uint8Array(0)), "\\# 0");
});
