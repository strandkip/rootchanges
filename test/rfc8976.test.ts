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

/*
 * ZONEMD and DNSSEC against RFC 8976's own examples (appendix A), kept
 * in test/rfc8976 as the RFC prints them.
 */

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { type TrustAnchor, checkDnssec, parseKey } from "../src/dnssec.ts";
import { parseName, nameWire } from "../src/name.ts";
import { hex } from "../src/poll.ts";
import { parseZone } from "../src/zone.ts";
import { checkZonemd, zoneDigest } from "../src/zonemd.ts";

const dir = new URL("./rfc8976/", import.meta.url);
const load = (f: string, origin: string) => {
	const o = parseName(origin, []);
	return { o, rrs: parseZone(readFileSync(new URL(f, dir), "utf8"), o) };
};

for (const f of ["A.1.zone", "A.2.zone", "A.3.zone", "A.4.zone"]) {
	test(`RFC 8976 ${f}: its ZONEMD matches`, async () => {
		const { o, rrs } = load(f, f === "A.4.zone" ? "uri.arpa." :
		    "example.");
		const r = await checkZonemd(rrs, o);
		assert.equal(r.ok, true, r.detail);
	});
}

test("RFC 8976 A.3: the SHA-512 digest matches too", async () => {
	const { o, rrs } = load("A.3.zone", "example.");
	const d = await zoneDigest(rrs, o, 2);
	assert.equal(hex(d!), "08cfa1115c7b948c4163a901270395ea226a930cd2cbcf2f" +
	    "a9a5e6eb85f37c8a4e114d884e66f176eab121cb02db7d652e0cc4827e7a3204" +
	    "f166b47e5613fd27");
	assert.equal(await zoneDigest(rrs, o, 240), null);
});

test("A changed record fails the ZONEMD", async () => {
	const { o, rrs } = load("A.1.zone", "example.");
	const a = rrs.find((rr) => rr.type === 1)!;
	a.rdata = Uint8Array.of(203, 0, 113, 64);
	const r = await checkZonemd(rrs, o);
	assert.equal(r.ok, false);
	assert.match(r.detail, /does not match/);
});

test("A2: out-of-zone data, duplicates and case make no difference",
    async () => {
	const { o, rrs } = load("A.2.zone", "example.");
	const extra = parseZone("other.test. 1 IN TXT \"x\"\n" +
	    "DUPLICATE.example. 300 IN TXT \"I must be digested just once\"\n");
	assert.equal((await checkZonemd([...rrs, ...extra], o)).ok, true);
});

test("A ZONEMD whose serial is not the SOA's is not used", async () => {
	const { o, rrs } = load("A.1.zone", "example.");
	const md = rrs.find((rr) => rr.type === 63)!;
	md.rdata = Uint8Array.from([0x78, 0x4e, 0x36, 0xdd, ...md.rdata.subarray(4)]);
	const r = await checkZonemd(rrs, o);
	assert.equal(r.ok, false);
	assert.match(r.detail, /no ZONEMD with the SOA's serial/);
	assert.equal(r.unsupported, undefined, "a stale ZONEMD is a failure");
});

test("No ZONEMD at all", async () => {
	const { o, rrs } = load("A.1.zone", "example.");
	const r = await checkZonemd(rrs.filter((rr) => rr.type !== 63), o);
	assert.equal(r.ok, false);
	assert.equal(r.detail, "no ZONEMD");
});

async function uriAnchors(rrs: ReturnType<typeof load>["rrs"],
    o: ReturnType<typeof load>["o"]): Promise<TrustAnchor[]> {
	const out: TrustAnchor[] = [];
	for (const rr of rrs.filter((r) => r.type === 48)) {
		const k = parseKey(rr.rdata)!;
		if (k.flags !== 257)
			continue;
		const d = new Uint8Array(await crypto.subtle.digest("SHA-256",
		    Uint8Array.from([...nameWire(o), ...k.rdata])));
		out.push({ keyTag: k.tag, algorithm: 8, digestType: 2,
		    digest: hex(d) });
	}
	return out;
}

const URI_WHEN = Date.UTC(2021, 0, 25);

test("uri.arpa: the DNSKEY and ZONEMD signatures check", async () => {
	const { o, rrs } = load("A.4.zone", "uri.arpa.");
	const anchors = await uriAnchors(rrs, o);
	assert.equal(anchors.length, 2);
	const r = await checkDnssec(rrs, o, anchors, URI_WHEN);
	assert.equal(r.ok, true, r.detail);
	assert.equal(r.anchor, 12670);
	/* Without a time, as for a zone from an archive. */
	assert.equal((await checkDnssec(rrs, o, anchors, null)).ok, true);
});

test("uri.arpa: signatures outside their validity fail", async () => {
	const { o, rrs } = load("A.4.zone", "uri.arpa.");
	const anchors = await uriAnchors(rrs, o);
	const late = await checkDnssec(rrs, o, anchors, Date.UTC(2021, 2, 1));
	assert.equal(late.ok, false);
	assert.match(late.detail, /not current/);
	const early = await checkDnssec(rrs, o, anchors, Date.UTC(2021, 0, 1));
	assert.equal(early.ok, false);
});

test("uri.arpa: a trust anchor for another key fails", async () => {
	const { o, rrs } = load("A.4.zone", "uri.arpa.");
	const anchors = await uriAnchors(rrs, o);
	const wrong = anchors.map((a) => ({ ...a, digest: a.digest.replace(/^./,
	    (c) => c === "0" ? "1" : "0") }));
	const r = await checkDnssec(rrs, o, wrong, URI_WHEN);
	assert.equal(r.ok, false);
	assert.match(r.detail, /trust anchor/);
	assert.equal((await checkDnssec(rrs, o, [], URI_WHEN)).ok, false);
});

test("uri.arpa: a changed ZONEMD fails its signature", async () => {
	const { o, rrs } = load("A.4.zone", "uri.arpa.");
	const anchors = await uriAnchors(rrs, o);
	const md = rrs.find((rr) => rr.type === 63)!;
	md.rdata = Uint8Array.from(md.rdata);
	md.rdata[md.rdata.length - 1] ^= 1;
	const r = await checkDnssec(rrs, o, anchors, URI_WHEN);
	assert.equal(r.ok, false);
	assert.match(r.detail, /ZONEMD/);
	assert.equal((await checkZonemd(rrs, o)).ok, false);
});
