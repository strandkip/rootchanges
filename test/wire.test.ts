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

/* DNS messages: the queries, SOA answers, and AXFR's stream. */

import assert from "node:assert/strict";
import { test } from "node:test";
import { parseZone } from "../src/zone.ts";
import { AXFR, Axfr, SOA, WireError, decodeAnswer, encodeQuery,
    soaFromAnswer } from "../src/wire.ts";
import { baseZone, message } from "./helpers.ts";

const hexOf = (b: Uint8Array) => Buffer.from(b).toString("hex");
const QR_AA = 0x8400;

test("Queries are for the root, class IN, with RD clear", () => {
	assert.equal(hexOf(encodeQuery(0x1234, SOA)),
	    "123400000001000000000000000006" + "0001");
	assert.equal(hexOf(encodeQuery(1, AXFR)),
	    "00010000000100000000000000" + "00fc0001");
});

test("The SOA's serial from an authoritative answer", () => {
	const soa = parseZone(baseZone(2026121901)).filter((r) => r.type === 6);
	const ok = message(7, QR_AA, soa, { type: SOA });
	assert.equal(soaFromAnswer(ok, 7), 2026121901);
	assert.throws(() => soaFromAnswer(ok, 8), /does not match/);
	assert.throws(() => soaFromAnswer(message(7, 0x8000, soa,
	    { type: SOA }), 7), /not authoritative/);
	assert.throws(() => soaFromAnswer(message(7, 0x8405, [],
	    { type: SOA }), 7), /REFUSED/);
	assert.throws(() => soaFromAnswer(message(7, QR_AA, [],
	    { type: SOA }), 7), /no root SOA/);
	assert.throws(() => soaFromAnswer(message(7, 0x0400, soa,
	    { type: SOA }), 7), /does not match/);
});

test("Compressed names are written out, pointers must point back", () => {
	/* nl. NS ns1.nl., the RDATA's "nl." a pointer to the owner. */
	const m = Uint8Array.from([0, 1, 0x84, 0, 0, 0, 0, 1, 0, 0, 0, 0,
	    2, 0x4e, 0x6c, 0, 0, 2, 0, 1, 0, 0, 0, 60, 0, 6,
	    3, 0x4e, 0x53, 0x31, 0xc0, 12]);
	const a = decodeAnswer(m);
	assert.equal(hexOf(a.answers[0].rdata), "036e7331026e6c00",
	    "written out and lowercased");
	assert.equal(hexOf(a.answers[0].owner[0]), "6e6c");
	/* A pointer to itself, and one forwards. */
	const self = Uint8Array.from(m);
	self[12] = 0xc0;
	self[13] = 12;
	assert.throws(() => decodeAnswer(self), WireError);
	const fwd = Uint8Array.from(m);
	fwd[12] = 0xc0;
	fwd[13] = 26;
	assert.throws(() => decodeAnswer(fwd), WireError);
});

test("Truncated and malformed messages throw WireError", () => {
	const soa = parseZone(baseZone(1)).filter((r) => r.type === 6);
	const ok = message(7, QR_AA, soa, { type: SOA });
	for (let n = 0; n < ok.length; n++)
		assert.throws(() => decodeAnswer(ok.subarray(0, n)), WireError,
		    `cut at ${n}`);
	const bad = Uint8Array.from(ok);
	bad[17] = 0x80;		/* an unknown label type in the owner */
	assert.throws(() => decodeAnswer(bad), WireError);
});

test("AXFR: the zone between the opening and closing SOA", () => {
	const rrs = parseZone(baseZone(5));
	const soa = rrs[0];
	const x = new Axfr(9);
	x.add(message(9, QR_AA, rrs.slice(0, 4), { type: AXFR }));
	assert.equal(x.done(), false);
	assert.throws(() => x.records(), /before the closing SOA/);
	x.add(message(9, QR_AA, [...rrs.slice(4), soa]));
	assert.equal(x.done(), true);
	assert.deepEqual(x.records(), rrs);
	assert.throws(() => x.add(message(9, QR_AA, [soa])), /after/);
});

test("AXFR: one with too many records is refused", () => {
	const [soa, a] = parseZone(". 1 IN SOA a. b. 1 1 1 1 1\n" +
	    "a. 1 IN A 192.0.2.1\n");
	const x = new Axfr(9);
	x.add(message(9, QR_AA, [soa]));
	const many = message(9, QR_AA, Array(2000).fill(a));
	assert.throws(() => {
		for (let i = 0; i < 101; i++)
			x.add(many);
	}, /more than 200000 records/);
});

test("AXFR: refusals and mistakes", () => {
	const rrs = parseZone(baseZone(5));
	assert.throws(() => new Axfr(9).add(message(9, 0x8405, [])),
	    /REFUSED/);
	assert.throws(() => new Axfr(9).add(message(8, QR_AA, rrs)),
	    /does not match/);
	assert.throws(() => new Axfr(9).add(message(9, QR_AA, rrs.slice(1))),
	    /does not start with the SOA/);
	assert.throws(() => new Axfr(9).add(message(9, QR_AA,
	    [...rrs, rrs[0], rrs[1]])), /after the closing SOA/);
});
