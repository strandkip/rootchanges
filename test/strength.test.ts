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
import { modulusBits, strengthOf, strengthText } from "../src/strength.ts";

const rsa = (elen: number[], modulus: number[]) =>
    new Uint8Array([...elen, ...new Array(elen.length === 1 ? elen[0] :
    (elen[1] << 8) | elen[2]).fill(1), ...modulus]);

test("An RSA key's modulus, in bits (RFC 3110)", () => {
	assert.equal(modulusBits(rsa([3], [0x80, ...new Array(255).fill(0)])),
	    2048);
	assert.equal(modulusBits(rsa([3], [0x01, 0])), 9, "a short top byte");
	assert.equal(modulusBits(rsa([3], [0, 0, 0xff])), 8,
	    "leading zeros do not count");
	assert.equal(modulusBits(rsa([0, 1, 0], [0xff, 0xff])), 16,
	    "a long exponent's length in three octets");
	assert.equal(modulusBits(rsa([3], [])), null, "no modulus");
	assert.equal(modulusBits(new Uint8Array([0, 1])), null, "truncated");
	assert.equal(modulusBits(new Uint8Array()), null);
	assert.equal(modulusBits(new Uint8Array([9, 1, 2])), null,
	    "an exponent longer than the key");
});

test("Comparable strengths follow NIST's tables", () => {
	const of = (alg: number, bits: number) => strengthOf(alg,
	    rsa([3], [0x80, ...new Array(bits / 8 - 1).fill(0)])).symmetric;
	assert.deepEqual([1016, 1024, 2048, 2056, 3072, 4096, 7680, 15360]
	    .map((b) => of(8, b)), [0, 80, 112, 112, 128, 128, 192, 256]);
	const fixed = (alg: number, key = new Uint8Array(64)) =>
	    strengthOf(alg, key);
	assert.equal(fixed(13).symmetric, 128);
	assert.equal(fixed(14).symmetric, 192);
	assert.equal(fixed(15).symmetric, 128);
	assert.equal(fixed(16).symmetric, 224);
	assert.equal(fixed(23).symmetric, 128);
	assert.equal(fixed(23, new Uint8Array(128)).symmetric, 256);
	assert.deepEqual(fixed(18), { modulus: null, symmetric: null,
	    category: 2, kind: "post-quantum" });
	assert.deepEqual(fixed(200), { modulus: null, symmetric: null,
	    category: null, kind: null }, "unknown: nothing claimed");
	assert.equal(fixed(5).kind, "traditional");
	assert.equal(fixed(5).modulus, null);
});

test("Strength in words", () => {
	assert.equal(strengthText("RSASHA1", strengthOf(5,
	    rsa([3], [0x80, ...new Array(127).fill(0)]))),
	    "RSASHA1 with a 1,024-bit modulus, comparable to an 80-bit " +
	    "symmetric key, a traditional algorithm");
	assert.equal(strengthText("RSAMD5", strengthOf(1, rsa([3], [0xff]))),
	    "RSAMD5 with an 8-bit modulus, weaker than an 80-bit symmetric " +
	    "key, a traditional algorithm");
	assert.equal(strengthText("ED25519", strengthOf(15, new Uint8Array(32))),
	    "ED25519, comparable to a 128-bit symmetric key, a traditional " +
	    "algorithm");
	assert.equal(strengthText("PRIVATEDNS", strengthOf(253,
	    new Uint8Array())), "PRIVATEDNS");
});
