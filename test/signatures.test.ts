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

/* Checking every signature in a zone from before ZONEMD. */

import assert from "node:assert/strict";
import { test } from "node:test";
import { checkSignatures, signatureReport } from "../src/dnssec.ts";
import { parseZone } from "../src/zone.ts";
import { checkZone } from "../src/poll.ts";
import { baseZone, fullySigned, makeKeys, NOW, signedZone } from
    "./helpers.ts";

test("Every signature in a fully signed zone verifies", async () => {
	const keys = await makeKeys();
	const z = await fullySigned(2015010100, keys);
	const r = await checkSignatures(parseZone(z), [], keys.anchors);
	/* DNSKEY, SOA, NS and NSEC at the apex, two NSEC and a DS below. */
	assert.deepEqual(r, { ok: true, anchor: keys.ksk.tag, detail: "all 7 " +
	    `signatures verify, the DNSKEY RRset's with the key with tag ` +
	    `${keys.ksk.tag}` });
});

test("One bad signature, or none at all, fails the zone", async () => {
	const keys = await makeKeys();
	const z = await fullySigned(2015010100, keys);
	const bad = z.replace("0123456789abcdef0123", "f123456789abcdef0123");
	const r = await checkSignatures(parseZone(bad), [], keys.anchors);
	assert.equal(r.ok, false);
	assert.equal(r.anchor, keys.ksk.tag);
	assert.equal(r.detail, "the signature over example. DS does not verify");
	/* A signature over an RRset the zone does not hold. */
	const orphan = z.split("\n").filter((l) => !/^example\.\t\d+\tIN\tDS/
	    .test(l)).join("\n");
	assert.match((await checkSignatures(parseZone(orphan), [],
	    keys.anchors)).detail, /over example\. DS does not verify/);
	/* Before the root was signed. */
	const none = await checkSignatures(parseZone(baseZone(2009010100)), [],
	    keys.anchors);
	assert.deepEqual(none, { ok: false, detail: "no DNSKEY at the apex" });
	/* Signed, but by a key no trust anchor names. */
	const other = await makeKeys();
	assert.equal((await checkSignatures(parseZone(z), [], other.anchors))
	    .ok, false);
});

test("An archived zone from before ZONEMD is graded by its signatures",
    async () => {
	const keys = await makeKeys();
	const z = parseZone(await fullySigned(2015010100, keys));
	const c = await checkZone(z, null, keys.anchors);
	assert.equal(c.checks, 1);
	assert.equal(c.verified, false);
	assert.match(c.detail, /^no ZONEMD; all 7 signatures verify/);
	/* A fresh fetch needs its ZONEMD: no grade without one. */
	assert.equal((await checkZone(z, NOW, keys.anchors)).checks, 0);
	/* With a ZONEMD, the ZONEMD decides, archived or not. */
	const md = parseZone(await signedZone(2026121900, keys));
	assert.equal((await checkZone(md, null, keys.anchors)).checks, 2);
	const broken = md.filter((rr) => rr.type !== 43);
	assert.equal((await checkZone(broken, null, keys.anchors)).checks, 0);
});

test("A ZONEMD that cannot be checked falls back to the signatures",
    async () => {
	const keys = await makeKeys();
	const z = await fullySigned(2023120600, keys);
	/* The root's placeholder, from September to December 2023, signed. */
	const placeholder = await fullySigned(2023120600, keys,
	    ".\t86400\tIN\tZONEMD\t2023120600 1 241 " + "00".repeat(48));
	const c = await checkZone(parseZone(placeholder), null, keys.anchors);
	assert.equal(c.checks, 1);
	assert.match(c.detail, /^no ZONEMD with the SIMPLE scheme and a known /);
	/* One it can check, but which does not match, is a failure. */
	const wrong = z + ".\t86400\tIN\tZONEMD\t2023120600 1 1 " +
	    "00".repeat(48) + "\n";
	assert.equal((await checkZone(parseZone(wrong), null, keys.anchors))
	    .checks, 0);
	const stale = z + ".\t86400\tIN\tZONEMD\t2023120500 1 1 " +
	    "00".repeat(48) + "\n";
	assert.equal((await checkZone(parseZone(stale), null, keys.anchors))
	    .checks, 0);
});

test("A signed zone with a signature or a record taken out fails",
    async () => {
	const keys = await makeKeys();
	const z = (await fullySigned(2015010100, keys)).trimEnd().split("\n");
	const without = async (...what: RegExp[]) => (await checkSignatures(
	    parseZone(z.filter((l) => !what.some((w) => w.test(l)))
	    .join("\n") + "\n"), [], keys.anchors));
	const cases: [RegExp[], string][] = [
		[[/^\.\t.*RRSIG\tSOA/], "there is no signature over . SOA"],
		[[/^\.\t.*RRSIG\tNS /], "there is no signature over . NS"],
		[[/^example\.\t.*RRSIG\tDS/],
		    "there is no signature over example. DS"],
		[[/^example\.\t.*RRSIG\tNSEC/],
		    "there is no signature over example. NSEC"],
		/* The records and their signatures both. */
		[[/^example\.\t.*\tDS[\t ]/],
		    "example. has no DS, which its NSEC lists"],
		[[/^example\.\t.*\tNSEC[\t ]/], "example. has no NSEC"],
		[[/\tNSEC[\t ]/], ". has no NSEC"],
	];
	for (const [what, detail] of cases)
		assert.deepEqual(await without(...what), { ok: false,
		    anchor: keys.ksk.tag, detail });
	/* An address under no cut is not signed, and is not held against it. */
	assert.equal((await without()).ok, true);
});

test("Repeated records and signatures cost no more to check", async () => {
	const keys = await makeKeys();
	const z = await fullySigned(2015010100, keys);
	const l = z.split("\n");
	const again = l.filter((x) => /^\.\t.*\tNS\t/.test(x)).join("\n") + "\n";
	const sig = l.find((x) => /^\.\t.*\tRRSIG\tNS /.test(x))! + "\n";
	const rrs = parseZone(z + again.repeat(20000) + sig.repeat(4000));
	const start = Date.now();
	const r = await checkSignatures(rrs, [], keys.anchors);
	assert.match(r.detail, /^all 7 signatures verify/);
	const s = await signatureReport(rrs, [], keys.anchors);
	assert.deepEqual([s.ksk.total, s.zsk.total, s.zsk.bad], [1, 6, []]);
	assert.ok(Date.now() - start < 10000, `${Date.now() - start} ms`);
});

test("A crowd of keys or signatures at the apex is not tried", async () => {
	const keys = await makeKeys();
	const z = await fullySigned(2015010100, keys);
	const key = z.split("\n").find((x) => /\tDNSKEY\t256/.test(x))! + "\n";
	const r = await checkSignatures(parseZone(z + key.repeat(100)), [],
	    keys.anchors);
	assert.match(r.detail, /^too many keys or signatures at the apex/);
});
