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
 * of each kind, and how many have a DS, by algorithm and digest type.
 * The kinds come from the names alone, so they can be worked out for
 * any revision, however old:
 *
 * - IDN: a label in its ASCII form, xn--, whether a country's or not.
 * - ccTLD: two ASCII letters, as ISO 3166-1 codes are.
 * - legacy gTLD: those that were there before the 2012 round: the
 *   originals, arpa, and those of the 2000 and 2004 rounds, with post
 *   and xxx.
 * - new gTLD: the rest, nearly all from the 2012 round.
 */

import type { RR } from "./zone.ts";

const NS = 2, DS = 43;

export type Kind = "cc" | "legacy" | "gtld" | "idn";
export const KINDS: Kind[] = ["cc", "legacy", "gtld", "idn"];
export const KIND_NAMES: Record<Kind, string> = {
	cc: "ccTLDs", legacy: "legacy gTLDs", gtld: "new gTLDs", idn: "IDN TLDs",
};

export const LEGACY = new Set(["com", "net", "org", "edu", "gov", "mil",
    "int", "arpa", "aero", "biz", "coop", "info", "museum", "name", "pro",
    "asia", "cat", "jobs", "mobi", "tel", "travel", "post", "xxx"]);

export function kindOf(tld: string): Kind {
	if (tld.startsWith("xn--"))
		return "idn";
	if (/^[a-z]{2}$/.test(tld))
		return "cc";
	return LEGACY.has(tld) ? "legacy" : "gtld";
}

export interface Stats {
	serial: number;
	tlds: number;
	kinds: Record<Kind, number>;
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
	const kinds: Record<Kind, number> = { cc: 0, legacy: 0, gtld: 0, idn: 0 };
	for (const t of tlds)
		kinds[kindOf(t)]++;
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
	return { serial, tlds: tlds.size, kinds, signed, algorithms, digests };
}
