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
 * How strong a DNSSEC key is, as people compare keys: an RSA key's
 * modulus in bits, the symmetric key it is comparable to, and whether
 * its algorithm is traditional or post-quantum.
 *
 * Comparable strengths are NIST's: SP 800-57 Part 1 Revision 5, table
 * 2, for RSA by modulus and elliptic curves by the size of n, and SP
 * 800-186 for Ed25519 and Ed448. ML-DSA has no symmetric equivalent;
 * FIPS 204 puts ML-DSA-44 in NIST's security category 2.
 *
 * "Traditional" is as RFC 9794 has it: algorithms based on integer
 * factorisation or discrete logarithms, finite-field or elliptic-curve,
 * which a cryptographically relevant quantum computer would break.
 * "Post-quantum" algorithms are designed to resist one. The IANA
 * registry records neither, so they are listed here by number; an
 * algorithm in neither list is described by neither word.
 */

import { thousands } from "./summary.ts";

const RSA = new Set([1, 5, 7, 8, 10]);
const TRADITIONAL = new Set([1, 3, 5, 6, 7, 8, 10, 12, 13, 14, 15, 16, 17,
    23]);
const POST_QUANTUM = new Set([18, 19]);

/* Comparable symmetric strength in bits, by algorithm, where fixed. */
const FIXED: Record<number, number> = {
	12: 128,	/* GOST R 34.10-2001, a 256-bit curve */
	13: 128,	/* P-256 */
	14: 192,	/* P-384 */
	15: 128,	/* Ed25519 */
	16: 224,	/* Ed448 */
	17: 128,	/* SM2, a 256-bit curve */
};

/* NIST's security category, for post-quantum algorithms. */
const CATEGORY: Record<number, number> = { 18: 2, 19: 2 };

export interface Strength {
	modulus: number | null;		/* RSA only: the modulus, in bits */
	symmetric: number | null;	/* comparable symmetric key, in bits */
	category: number | null;	/* NIST's, for post-quantum */
	kind: "traditional" | "post-quantum" | null;
}

/* An RSA public key's modulus in bits (RFC 3110 section 2), or null. */
export function modulusBits(key: Uint8Array): number | null {
	if (key.length < 1)
		return null;
	let p = 1, elen = key[0];
	if (elen === 0) {
		if (key.length < 3)
			return null;
		elen = (key[1] << 8) | key[2];
		p = 3;
	}
	p += elen;
	while (p < key.length && key[p] === 0)
		p++;
	if (p >= key.length)
		return null;
	return (key.length - p - 1) * 8 + (32 - Math.clz32(key[p]));
}

/* SP 800-57 Part 1, table 2, for an RSA modulus. */
function rsaStrength(bits: number): number {
	return bits >= 15360 ? 256 : bits >= 7680 ? 192 : bits >= 3072 ? 128 :
	    bits >= 2048 ? 112 : bits >= 1024 ? 80 : 0;
}

/* A DNSKEY's strength, from its algorithm and public key. */
export function strengthOf(algorithm: number, key: Uint8Array): Strength {
	const kind = TRADITIONAL.has(algorithm) ? "traditional" :
	    POST_QUANTUM.has(algorithm) ? "post-quantum" : null;
	if (RSA.has(algorithm)) {
		const modulus = modulusBits(key);
		return { modulus, symmetric: modulus === null ? null :
		    rsaStrength(modulus), category: null, kind };
	}
	/* GOST R 34.10-2012 comes with a 256-bit or a 512-bit curve. */
	const symmetric = algorithm === 23 ? (key.length >= 128 ? 256 : 128) :
	    FIXED[algorithm] ?? null;
	return { modulus: null, symmetric, category: CATEGORY[algorithm] ?? null,
	    kind };
}

/* "a 2,048", "an 80", "an 8,192", "an 11", as the number is said. */
function an(n: number): string {
	const s = thousands(n);
	return `${/^(8|1[18](,|$))/.test(s) ? "an" : "a"} ${s}`;
}

/*
 * In words: "RSASHA256 with a 2,048-bit modulus, comparable to a
 * 112-bit symmetric key, a traditional algorithm".
 */
export function strengthText(name: string, s: Strength): string {
	const parts = [s.modulus === null ? name :
	    `${name} with ${an(s.modulus)}-bit modulus`];
	if (s.symmetric !== null)
		parts.push(s.symmetric === 0 ? "weaker than an 80-bit symmetric key" :
		    `comparable to ${an(s.symmetric)}-bit symmetric key`);
	if (s.category !== null)
		parts.push(`in NIST's security category ${s.category}`);
	if (s.kind !== null)
		parts.push(`${s.kind === "traditional" ? "a traditional" :
		    "a post-quantum"} algorithm`);
	return parts.join(", ");
}

/* Whether an algorithm, by number, is post-quantum. */
export const postQuantum = (algorithm: number) => POST_QUANTUM.has(algorithm);
