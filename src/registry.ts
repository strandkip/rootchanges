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
 * Names for DNSSEC algorithm and DS digest numbers, from the IANA
 * registries as korimako's generated snapshot had them (its
 * src/registry.ts, algorithms updated 3 December 2026, digests 13
 * January 2026):
 * https://www.iana.org/assignments/dns-sec-alg-numbers/
 * https://www.iana.org/assignments/ds-rr-types/
 * Numbers not here are shown as numbers.
 */

export const ALGORITHMS: { [n: number]: string } = {
	1: "RSAMD5", 3: "DSA", 5: "RSASHA1", 6: "DSA-NSEC3-SHA1",
	7: "RSASHA1-NSEC3-SHA1", 8: "RSASHA256", 10: "RSASHA512",
	12: "ECC-GOST", 13: "ECDSAP256SHA256", 14: "ECDSAP384SHA384",
	15: "ED25519", 16: "ED448", 17: "SM2SM3", 18: "MLDSA44",
	19: "MTLMLDSA44", 23: "ECC-GOST12", 253: "PRIVATEDNS",
	254: "PRIVATEOID",
};

export const DIGESTS: { [n: number]: string } = {
	1: "SHA-1", 2: "SHA-256", 3: "GOST R 34.11-94", 4: "SHA-384",
	5: "GOST R 34.11-2012", 6: "SM3",
};

export function algorithmName(n: number): string {
	return ALGORITHMS[n] ?? `algorithm ${n}`;
}

export function digestName(n: number): string {
	return DIGESTS[n] ?? `digest ${n}`;
}
