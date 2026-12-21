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

/* Events: the changes worth telling, and how they are said. */

import assert from "node:assert/strict";
import { test } from "node:test";
import { diffZones } from "../src/diff.ts";
import { headlineText } from "../src/events.ts";
import { parseZone } from "../src/zone.ts";

const SOA = (serial: number, refresh = 1800) =>
    `.\t86400\tIN\tSOA\ta.root-servers.net. nstld.verisign-grs.com. ` +
    `${serial} ${refresh} 900 604800 86400`;

/* A KSK with a known tag would need real key material; these are toys. */
function zone(serial: number, extra: string[] = [], drop: RegExp[] = [],
    refresh = 1800): string {
	const lines = [
		SOA(serial, refresh),
		".\t518400\tIN\tNS\ta.root-servers.net.",
		".\t518400\tIN\tNS\tb.root-servers.net.",
		".\t172800\tIN\tDNSKEY\t256 3 8 AwEAAQ==",
		".\t172800\tIN\tDNSKEY\t257 3 8 AwEAAg==",
		`.\t86400\tIN\tRRSIG\tSOA 8 0 86400 20270101000000 20261219000000 8763 . ${btoa(String(serial))}`,
		"example.\t172800\tIN\tNS\tns1.example.",
		"example.\t172800\tIN\tNS\tns2.example.net.",
		"example.\t86400\tIN\tDS\t12345 13 2 " + "01".repeat(32),
		"ns1.example.\t172800\tIN\tA\t192.0.2.1",
		"plain.\t172800\tIN\tNS\tns.plain.",
		"plain.\t172800\tIN\tNS\tns2.plain.",
		"ns.plain.\t172800\tIN\tA\t192.0.2.9",
		"ns2.plain.\t172800\tIN\tA\t192.0.2.10",
		"a.root-servers.net.\t518400\tIN\tA\t198.41.0.4",
		"b.root-servers.net.\t518400\tIN\tAAAA\t2801:1b8:10::b",
	];
	return [...lines.filter((l) => !drop.some((r) => r.test(l))),
	    ...extra].join("\n") + "\n";
}

const events = (a: string, b: string) =>
    diffZones(parseZone(a), parseZone(b)).events;
const said = (a: string, b: string) =>
    events(a, b).map((e) => `${e.tld} ${e.kind}: ${e.text}`);

test("Signatures, the serial and TTLs alone are no events", () => {
	assert.deepEqual(events(zone(1), zone(2)), []);
	assert.deepEqual(events(zone(1), zone(2, ["plain.\t86400\tIN\tNS\tns.plain.",
	    "plain.\t86400\tIN\tNS\tns2.plain."], [/^plain\.\t/])), []);
	assert.equal(headlineText([]), "");
});

test("TLDs added and removed", () => {
	const add = said(zone(1), zone(2, ["new.\t172800\tIN\tNS\tns1.example.",
	    "new.\t172800\tIN\tNS\tns2.example.",
	    "new.\t86400\tIN\tDS\t1 8 2 " + "02".repeat(32)]));
	assert.deepEqual(add, ["new tld-added: .new was added to the root zone, " +
	    "with 2 name servers, signed with RSASHA256."]);
	assert.deepEqual(said(zone(1), zone(2, [], [/^plain\.|^ns\d?\.plain/])),
	    ["plain tld-removed: .plain was removed from the root zone."]);
	assert.deepEqual(said(zone(1), zone(2, ["bare.\t172800\tIN\tNS\tns1.example."])),
	    ["bare tld-added: .bare was added to the root zone, with 1 name server, unsigned."]);
});

test("A TLD's name servers, glue and DS", () => {
	assert.deepEqual(said(zone(1), zone(2, ["plain.\t172800\tIN\tNS\tns3.example."],
	    [/^plain\.\t172800\tIN\tNS\tns2/])),
	    ["plain ns: .plain's name servers changed: ns3.example added and ns2.plain removed."]);
	assert.deepEqual(said(zone(1), zone(2, ["ns.plain.\t172800\tIN\tA\t192.0.2.99"],
	    [/^ns\.plain/])), ["plain glue: .plain's glue changed: ns.plain moved from 192.0.2.9 to 192.0.2.99."]);
	assert.deepEqual(said(zone(1), zone(2, [], [/^example\.\t86400\tIN\tDS/])),
	    ["example unsigned: .example is no longer signed: its DS records were removed."]);
	assert.deepEqual(said(zone(1), zone(2, ["plain.\t86400\tIN\tDS\t7 15 2 " +
	    "03".repeat(32)])), ["plain signed: .plain is now signed, with ED25519."]);
	assert.deepEqual(said(zone(1), zone(2, ["example.\t86400\tIN\tDS\t999 8 2 " +
	    "04".repeat(32)], [/^example\.\t86400\tIN\tDS/])),
	    ["example ds-algorithm: .example's DS records are now for RSASHA256, " +
	    "having been for ECDSAP256SHA256."]);
	assert.deepEqual(said(zone(1), zone(2, ["example.\t86400\tIN\tDS\t999 13 2 " +
	    "04".repeat(32)], [/^example\.\t86400\tIN\tDS/])),
	    ["example ds: .example's DS records changed: key 999 added and key 12345 removed; the keys are ECDSAP256SHA256, comparable to a 128-bit symmetric key, a traditional algorithm."]);
	assert.deepEqual(said(zone(1), zone(2, ["example.\t86400\tIN\tDS\t12345 13 2 " +
	    "02".repeat(32)], [/^example\.\t86400\tIN\tDS/])),
	    ["example ds: .example's DS records changed."],
	    "the same tag with a new digest: no keys to describe");
});

test("The root zone's own keys are named, never 'the apex'", () => {
	/* An RSA key with exponent 65537 and a 2,048-bit modulus. */
	const rsa2048 = btoa(String.fromCharCode(3, 1, 0, 1,
	    ...new Array(256).fill(0xc5)));
	const e = said(zone(1), zone(2, [`.\t172800\tIN\tDNSKEY\t256 3 8 ${rsa2048}`]));
	assert.equal(e.length, 1);
	assert.match(e[0], /^\. key-added: A new ZSK, key tag \d+, was published in the root zone: RSASHA256 with a 2,048-bit modulus, comparable to a 112-bit symmetric key, a traditional algorithm\.$/);
	const r = said(zone(1), zone(2, [], [/DNSKEY\t256/]));
	assert.match(r[0], /^\. key-removed: ZSK \d+ was taken out of the root zone: RSASHA256, a traditional algorithm\.$/,
	    "a key too short to measure is not given a size");
	const v = said(zone(1), zone(2, [".\t172800\tIN\tDNSKEY\t385 3 8 AwEAAg=="],
	    [/DNSKEY\t257/]));
	assert.match(v[0], /^\. key-revoked: KSK \d+ was revoked: RSASHA256, a traditional algorithm\.$/);
	const ml = said(zone(1), zone(2, [".\t172800\tIN\tDNSKEY\t256 3 18 AAAA"]));
	assert.match(ml[0], /published in the root zone: MLDSA44, in NIST's security category 2, a post-quantum algorithm\.$/);
	assert.deepEqual(said(zone(1), zone(2, ["plain.\t86400\tIN\tDS\t7 18 2 " +
	    "03".repeat(32)])), ["plain signed: .plain is now signed, with MLDSA44 (post-quantum)."]);
	for (const x of [e, r, v])
		assert.doesNotMatch(x.join(), /apex/);
});

test("Root servers, their addresses, the SOA and ZONEMD", () => {
	assert.deepEqual(said(zone(1), zone(2, ["a.root-servers.net.\t518400\tIN\tA\t198.41.0.5"],
	    [/^a\.root-servers\.net\.\t518400\tIN\tA/])),
	    [". root-addresses: a.root-servers.net moved from 198.41.0.4 to 198.41.0.5."]);
	assert.deepEqual(said(zone(1), zone(2, [], [], 3600)),
	    [". soa: The root zone's SOA refresh went from 1800 to 3600."]);
	assert.deepEqual(said(zone(1), zone(2, [".\t518400\tIN\tNS\tc.root-servers.net."])),
	    [". root-servers: The root zone's own name servers changed: c.root-servers.net added."]);
	assert.deepEqual(said(zone(1), zone(2, [`.\t86400\tIN\tZONEMD\t2 1 1 ${"ab".repeat(48)}`])),
	    [". zonemd: The root zone's ZONEMD changed: a SIMPLE SHA384 digest added."]);
	assert.deepEqual(said(zone(1), zone(2, [`.\t86400\tIN\tZONEMD\t2 1 241 ${"ab".repeat(48)}`])),
	    [". zonemd: The root zone's ZONEMD changed: a SIMPLE hash algorithm 241 digest added."]);
});

test("A revision's headline names what happened", () => {
	const two = events(zone(1), zone(2, [".\t172800\tIN\tDNSKEY\t256 3 8 AwEAAw==",
	    "new.\t172800\tIN\tNS\tns1.example."]));
	assert.equal(headlineText(two), "a new ZSK and .new added");
	const many = events(zone(1), zone(2, ["plain.\t86400\tIN\tDS\t7 15 2 " +
	    "03".repeat(32), "example.\t172800\tIN\tNS\tns3.example."]));
	assert.equal(headlineText(many), "2 delegations changed");
	const one = events(zone(1), zone(2, ["plain.\t86400\tIN\tDS\t7 15 2 " +
	    "03".repeat(32)]));
	assert.equal(headlineText(one), ".plain signed");
	const keys = events(zone(1), zone(2, [".\t172800\tIN\tDNSKEY\t256 3 8 AwEAAw==",
	    ".\t172800\tIN\tDNSKEY\t256 3 8 AwEABA=="]));
	assert.equal(keys.length, 2);
	assert.equal(headlineText(keys), "2 new ZSKs", "two keys, not one");
	const soa = (refresh: number, retry: number) =>
	    `.\t86400\tIN\tSOA\ta.root-servers.net. nstld.verisign-grs.com. ` +
	    `2 ${refresh} ${retry} 604800 86400`;
	const timers = events(zone(1), zone(2, [soa(3600, 1800)], [/\tSOA\t/]));
	assert.equal(headlineText(timers), "the SOA refresh and retry");
});
