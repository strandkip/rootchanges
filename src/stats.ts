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
 * The numbers behind the pictures, one row per revision: how many TLDs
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
 */

import type { RR } from "./zone.ts";
import { TLD_TYPES, type TldType } from "./tlds.ts";

const NS = 2, DS = 43;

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
	    digests };
}
