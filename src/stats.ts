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
 * The numbers behind the visualisations, one row per revision: how many TLDs
 * of each of IANA's types, how many are IDNs, and how many have a DS, by
 * algorithm and digest type.
 *
 * The types are those of IANA's root zone database: Country Code,
 * Generic, Special Use (arpa) and Test (the IDN test TLDs of 2007 to
 * 2013). A two-letter TLD is a ccTLD and any other is generic, except
 * those listed in src/tlds.ts, a snapshot of the database: the IDN
 * ccTLDs and the special and test ones. A TLD the snapshot does not
 * know goes by its name. Being an IDN, xn--, cuts across the types, so
 * it is counted on its own.
 *
 * And the root's own keys: each DNSKEY at the apex, and which of the
 * apex's RRsets its signatures cover.
 */

import type { RR } from "./zone.ts";
import { keyTag } from "./dnssec.ts";
import { TLD_TYPES, type TldType } from "./tlds.ts";

const SOA = 6, NS = 2, DS = 43, RRSIG = 46, DNSKEY = 48;
const REVOKE = 0x80, SEP = 1;

export type Kind = TldType;
export const KINDS: Kind[] = ["cc", "generic", "special", "test"];
export const KIND_NAMES: Record<Kind, string> = {
	cc: "ccTLDs", generic: "gTLDs", special: "special use", test: "test",
};

export function kindOf(tld: string): Kind {
	return Object.hasOwn(TLD_TYPES, tld) ? TLD_TYPES[tld] :
	    /^[a-z]{2}$/.test(tld) ? "cc" : "generic";
}

export interface Stats {
	serial: number;
	tlds: number;
	kinds: Record<Kind, number>;
	idn: number;			/* TLDs that are xn-- */
	signed: number;			/* TLDs with a DS */
	/* TLDs with a DS of each algorithm, and of each digest type. */
	algorithms: Record<string, number>;
	digests: Record<string, number>;
	keys: ApexKey[];
}

/* A DNSKEY at the apex. */
export interface ApexKey {
	tag: number;		/* its key tag without the REVOKE flag */
	ksk: boolean;		/* the SEP flag */
	revoked: boolean;	/* the REVOKE flag, RFC 5011 */
	algorithm: number;
	bits: number | null;	/* an RSA modulus's length; null otherwise */
	signsKeys: boolean;	/* an RRSIG over the DNSKEY RRset is its */
	signsZone: boolean;	/* an RRSIG over the SOA is its */
}

const RSA = new Set([1, 5, 7, 8, 10]);

/* An RSA key's modulus length in bits (RFC 3110 section 2). */
export function rsaBits(key: Uint8Array): number | null {
	let off = 1, e = key[0] ?? 0;
	if (e === 0) {
		e = ((key[1] ?? 0) << 8) | (key[2] ?? 0);
		off = 3;
	}
	let m = off + e;
	while (m < key.length && key[m] === 0)
		m++;
	if (e === 0 || m >= key.length)
		return null;
	return (key.length - m) * 8 - Math.clz32(key[m]) + 24;
}

/* The apex's DNSKEYs, in key tag order, and what each signs. */
export function apexKeys(rrs: RR[]): ApexKey[] {
	/* Types covered, by algorithm and key tag together. */
	const sigs = new Map<number, Set<number>>();
	const keys: { rd: Uint8Array; flags: number }[] = [];
	for (const r of rrs) {
		if (r.owner.length !== 0)
			continue;
		if (r.type === DNSKEY && r.rdata.length >= 5)
			keys.push({ rd: r.rdata, flags: (r.rdata[0] << 8) | r.rdata[1] });
		else if (r.type === RRSIG && r.rdata.length >= 19 &&
		    r.rdata[18] === 0) {
			/* By the root itself: its signer is the root name. */
			const covered = (r.rdata[0] << 8) | r.rdata[1];
			const tag = (r.rdata[2] << 16) | (r.rdata[16] << 8) |
			    r.rdata[17];
			let e = sigs.get(tag);
			if (e === undefined) {
				e = new Set();
				sigs.set(tag, e);
			}
			e.add(covered);
		}
	}
	return keys.map(({ rd, flags }) => {
		const tag = keyTag(rd);
		const plain = rd.slice();
		plain[1] &= ~REVOKE;
		const signs = sigs.get((rd[3] << 16) | tag);
		return { tag: keyTag(plain), ksk: (flags & SEP) !== 0,
		    revoked: (flags & REVOKE) !== 0, algorithm: rd[3],
		    bits: RSA.has(rd[3]) ? rsaBits(rd.subarray(4)) : null,
		    signsKeys: signs?.has(DNSKEY) ?? false,
		    signsZone: signs?.has(SOA) ?? false };
	}).sort((a, b) => a.tag - b.tag || Number(a.revoked) - Number(b.revoked));
}

/* A revision's numbers, from its records in canonical form. */
export function zoneStats(serial: number, rrs: RR[]): Stats {
	const dec = new TextDecoder();
	const tlds = new Set<string>();
	const ds = new Map<string, { a: Set<number>; d: Set<number> }>();
	for (const r of rrs) {
		if (r.owner.length !== 1)
			continue;
		const tld = dec.decode(r.owner[0]);
		if (r.type === NS)
			tlds.add(tld);
		else if (r.type === DS && r.rdata.length >= 4) {
			let e = ds.get(tld);
			if (e === undefined) {
				e = { a: new Set(), d: new Set() };
				ds.set(tld, e);
			}
			e.a.add(r.rdata[2]);
			e.d.add(r.rdata[3]);
		}
	}
	const kinds: Record<Kind, number> = { cc: 0, generic: 0, special: 0,
	    test: 0 };
	let idn = 0;
	for (const t of tlds) {
		kinds[kindOf(t)]++;
		if (t.startsWith("xn--"))
			idn++;
	}
	const algorithms: Record<string, number> = {};
	const digests: Record<string, number> = {};
	let signed = 0;
	for (const [tld, e] of ds) {
		/* A DS without a delegation is not a signed TLD. */
		if (!tlds.has(tld))
			continue;
		signed++;
		for (const a of e.a)
			algorithms[a] = (algorithms[a] ?? 0) + 1;
		for (const d of e.d)
			digests[d] = (digests[d] ?? 0) + 1;
	}
	return { serial, tlds: tlds.size, kinds, idn, signed, algorithms,
	    digests, keys: apexKeys(rrs) };
}
