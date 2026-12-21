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
 * ZONEMD (RFC 8976): the digest of a whole zone, by the SIMPLE scheme,
 * and checking it against the zone's own ZONEMD records.
 */

import { type Name, cmpBytes, compareNames, isSubdomain } from "./name.ts";
import { type RR, rrWire, soaSerial } from "./zone.ts";

export const ZONEMD = 63;
const RRSIG = 46;

const HASHES: { [h: number]: { name: string; length: number } } = {
	1: { name: "SHA-384", length: 48 },
	2: { name: "SHA-512", length: 64 },
};

export interface Zonemd {
	serial: number;
	scheme: number;
	hash: number;
	digest: Uint8Array;
}

export function parseZonemd(rd: Uint8Array): Zonemd | null {
	if (rd.length < 7)
		return null;
	return {
		serial: ((rd[0] << 24) >>> 0) + (rd[1] << 16) + (rd[2] << 8) + rd[3],
		scheme: rd[4], hash: rd[5], digest: rd.subarray(6),
	};
}

/* RFC 4034 section 6.3 order, then class, type and RDATA. */
export function compareRRs(a: RR, b: RR): number {
	return compareNames(a.owner, b.owner) || a.klass - b.klass ||
	    a.type - b.type || cmpBytes(a.rdata, b.rdata);
}

const covered = (rr: RR) => rr.rdata.length >= 2 ?
    (rr.rdata[0] << 8) | rr.rdata[1] : -1;

/*
 * The SIMPLE scheme's digest (RFC 8976 section 3.3.1): every record at
 * or below origin, occluded ones included, once each, in canonical
 * order, leaving out the apex ZONEMD RRset and its signatures.
 */
export async function zoneDigest(rrs: RR[], origin: Name, hash: number):
    Promise<Uint8Array | null> {
	const h = HASHES[hash];
	if (h === undefined)
		return null;
	const apex = (rr: RR) => rr.owner.length === origin.length;
	const keep = rrs.filter((rr) => isSubdomain(rr.owner, origin) &&
	    !(apex(rr) && (rr.type === ZONEMD ||
	    (rr.type === RRSIG && covered(rr) === ZONEMD))));
	keep.sort(compareRRs);
	const parts: Uint8Array[] = [];
	let total = 0;
	for (let i = 0; i < keep.length; i++) {
		if (i > 0 && compareRRs(keep[i], keep[i - 1]) === 0)
			continue;
		const w = rrWire(keep[i]);
		parts.push(w);
		total += w.length;
	}
	const all = new Uint8Array(total);
	let p = 0;
	for (const w of parts) {
		all.set(w, p);
		p += w.length;
	}
	return new Uint8Array(await crypto.subtle.digest(h.name, all));
}

export interface ZonemdResult {
	ok: boolean;
	/* What was checked, or why it could not be. */
	detail: string;
	/* The record that matched, if one did. */
	zonemd?: Zonemd;
	/* There is a ZONEMD, but none that could be checked. */
	unsupported?: boolean;
	/* There is no ZONEMD at all. */
	none?: boolean;
}

/*
 * Checks the zone against its apex ZONEMD records (RFC 8976 section
 * 4): one with the SOA's serial, the SIMPLE scheme and a hash this
 * code knows must match. Others are not verifiable and are passed
 * over.
 */
export async function checkZonemd(rrs: RR[], origin: Name):
    Promise<ZonemdResult> {
	const serial = soaSerial(rrs, origin);
	if (serial === null)
		return { ok: false, detail: "no SOA at the apex" };
	const mds = rrs.filter((rr) => rr.type === ZONEMD &&
	    rr.owner.length === origin.length && isSubdomain(rr.owner, origin))
	    .map((rr) => parseZonemd(rr.rdata))
	    .filter((z): z is Zonemd => z !== null);
	if (mds.length === 0)
		return { ok: false, none: true, detail: "no ZONEMD" };
	const known = mds.filter((z) => z.scheme === 1 &&
	    HASHES[z.hash] !== undefined &&
	    z.digest.length === HASHES[z.hash].length);
	/*
	 * Section 4: with no scheme and hash it supports, a verifier
	 * cannot check the digest, as for the root's placeholder ZONEMD
	 * with a private hash, from September to December 2023.
	 */
	if (known.length === 0)
		return { ok: false, unsupported: true, detail: "no ZONEMD " +
		    "with the SIMPLE scheme and a known hash" };
	const usable = known.filter((z) => z.serial === serial);
	if (usable.length === 0)
		return { ok: false, detail: "no ZONEMD with the SOA's serial" };
	const digests = new Map<number, Uint8Array | null>();
	for (const z of usable) {
		if (!digests.has(z.hash))
			digests.set(z.hash, await zoneDigest(rrs, origin, z.hash));
		const d = digests.get(z.hash);
		if (d !== null && d !== undefined && cmpBytes(d, z.digest) === 0)
			return { ok: true, zonemd: z,
			    detail: `ZONEMD ${HASHES[z.hash].name} matches` };
	}
	return { ok: false, detail: "ZONEMD digest does not match" };
}
