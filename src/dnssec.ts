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
 * DNSSEC, as much as checking a whole zone needs: the apex DNSKEY
 * RRset signed by a key that a trust anchor names, and the ZONEMD
 * RRset signed by a key in it. Taken from korimako's src/dnssec.ts
 * and cut down.
 */

import { type Name, cmpBytes, compareNames, lower, nameText, nameWire }
    from "./name.ts";
import { typeText } from "./rdata.ts";
import { algorithmName } from "./registry.ts";
import { type RR } from "./zone.ts";
import { ZONEMD } from "./zonemd.ts";

const NS = 2, SOA = 6, DS = 43, RRSIG = 46, NSEC = 47, DNSKEY = 48;
const subtle = crypto.subtle;

export interface TrustAnchor {
	keyTag: number;
	algorithm: number;
	digestType: number;
	digest: string;		/* hex */
}

/*
 * The root's trust anchors, from
 * https://data.iana.org/root-anchors/root-anchors.xml as korimako's
 * registry has them: KSK-2010, KSK-2017 and KSK-2024. KSK-2010's
 * validity ended in 2019, but it is kept so that zones from its time
 * can be checked.
 */
export const ROOT_ANCHORS: TrustAnchor[] = [
	{ keyTag: 19036, algorithm: 8, digestType: 2, digest:
	    "49AAC11D7B6F6446702E54A1607371607A1A41855200FD2CE1CDDE32F24E8FB5" },
	{ keyTag: 20326, algorithm: 8, digestType: 2, digest:
	    "E06D44B80B8F1D39A95C0B0D7C65D08458E880409BBC683457104237C7F8EC8D" },
	{ keyTag: 38696, algorithm: 8, digestType: 2, digest:
	    "683D2D0ACB8C9B712A1948B27F741219298D0A450D612C483AF444A4C0FB2B16" },
];

export interface Key {
	flags: number;
	algorithm: number;
	key: Uint8Array;
	tag: number;
	rdata: Uint8Array;
}

export interface Sig {
	typeCovered: number;
	algorithm: number;
	labels: number;
	originalTtl: number;
	expiration: number;
	inception: number;
	keyTag: number;
	signature: Uint8Array;
	head: Uint8Array;	/* the RDATA up to and including the signer */
}

/* RFC 4034 appendix B. */
export function keyTag(rdata: Uint8Array): number {
	if (rdata.length >= 4 && rdata[3] === 1) {
		const n = rdata.length;
		return n >= 7 ? (rdata[n - 3] << 8) | rdata[n - 2] : 0;
	}
	let ac = 0;
	for (let i = 0; i < rdata.length; i++)
		ac += i & 1 ? rdata[i] : rdata[i] << 8;
	ac += (ac >>> 16) & 0xffff;
	return ac & 0xffff;
}

export function parseKey(w: Uint8Array): Key | null {
	if (w.length < 5)
		return null;
	return { flags: (w[0] << 8) | w[1], algorithm: w[3],
	    key: w.subarray(4), tag: keyTag(w), rdata: w };
}

const u32 = (w: Uint8Array, p: number) =>
    ((w[p] << 24) >>> 0) + (w[p + 1] << 16) + (w[p + 2] << 8) + w[p + 3];

/* RRSIG RDATA in canonical form. */
export function parseSig(w: Uint8Array): Sig | null {
	if (w.length < 19)
		return null;
	let p = 18;
	for (;;) {
		if (p >= w.length)
			return null;
		const len = w[p];
		if (len === 0)
			break;
		if (len > 63 || p + 1 + len > w.length)
			return null;
		p += 1 + len;
	}
	p++;
	return {
		typeCovered: (w[0] << 8) | w[1], algorithm: w[2], labels: w[3],
		originalTtl: u32(w, 4), expiration: u32(w, 8),
		inception: u32(w, 12), keyTag: (w[16] << 8) | w[17],
		signature: w.subarray(p), head: w.subarray(0, p),
	};
}

function concat(parts: Uint8Array[]): Uint8Array {
	let n = 0;
	for (const p of parts)
		n += p.length;
	const out = new Uint8Array(n);
	n = 0;
	for (const p of parts) {
		out.set(p, n);
		n += p.length;
	}
	return out;
}

function toBuf(b: Uint8Array): ArrayBuffer {
	return b.slice().buffer as ArrayBuffer;
}

const DIGEST_HASH: { [t: number]: string } = {
	1: "SHA-1", 2: "SHA-256", 4: "SHA-384",
};

function fromHex(s: string): Uint8Array {
	const out = new Uint8Array(s.length / 2);
	for (let i = 0; i < out.length; i++)
		out[i] = parseInt(s.slice(2 * i, 2 * i + 2), 16);
	return out;
}

/* Does the trust anchor, a DS, name this key? RFC 4034 section 5.1.4. */
export async function anchorMatches(owner: Name, a: TrustAnchor, k: Key):
    Promise<boolean> {
	const h = DIGEST_HASH[a.digestType];
	if (h === undefined || a.keyTag !== k.tag ||
	    a.algorithm !== k.algorithm)
		return false;
	const d = new Uint8Array(await subtle.digest(h,
	    toBuf(concat([nameWire(owner), k.rdata]))));
	return cmpBytes(d, fromHex(a.digest)) === 0;
}

interface Algo {
	imp: SubtleCryptoImportKeyAlgorithm;
	ver: SubtleCryptoSignAlgorithm;
	rsa?: boolean;
	ec?: number;
}

const ALGOS: { [a: number]: Algo } = {
	5: { imp: { name: "RSASSA-PKCS1-v1_5", hash: "SHA-1" },
	    ver: { name: "RSASSA-PKCS1-v1_5" }, rsa: true },
	7: { imp: { name: "RSASSA-PKCS1-v1_5", hash: "SHA-1" },
	    ver: { name: "RSASSA-PKCS1-v1_5" }, rsa: true },
	8: { imp: { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" },
	    ver: { name: "RSASSA-PKCS1-v1_5" }, rsa: true },
	10: { imp: { name: "RSASSA-PKCS1-v1_5", hash: "SHA-512" },
	    ver: { name: "RSASSA-PKCS1-v1_5" }, rsa: true },
	13: { imp: { name: "ECDSA", namedCurve: "P-256" },
	    ver: { name: "ECDSA", hash: "SHA-256" }, ec: 32 },
	14: { imp: { name: "ECDSA", namedCurve: "P-384" },
	    ver: { name: "ECDSA", hash: "SHA-384" }, ec: 48 },
	15: { imp: { name: "Ed25519" }, ver: { name: "Ed25519" } },
};

function b64url(b: Uint8Array): string {
	let s = "";
	for (const c of b)
		s += String.fromCharCode(c);
	return btoa(s).replace(/\+/g, "-").replace(/\//g, "_")
	    .replace(/=+$/, "");
}

async function importKey(k: Key): Promise<CryptoKey | null> {
	const a = ALGOS[k.algorithm];
	if (a === undefined)
		return null;
	try {
		if (a.rsa) {
			const key = k.key;
			let elen = key[0], p = 1;
			if (elen === 0) {
				elen = (key[1] << 8) | key[2];
				p = 3;
			}
			if (key.length < 3 || elen === 0 || p + elen >= key.length)
				return null;
			return await subtle.importKey("jwk", { kty: "RSA",
			    n: b64url(key.subarray(p + elen)),
			    e: b64url(key.subarray(p, p + elen)), ext: true },
			    a.imp, false, ["verify"]);
		}
		if (a.ec !== undefined) {
			if (k.key.length !== 2 * a.ec)
				return null;
			return await subtle.importKey("raw",
			    toBuf(Uint8Array.from([4, ...k.key])), a.imp, false,
			    ["verify"]);
		}
		return await subtle.importKey("raw", toBuf(k.key), a.imp, false,
		    ["verify"]);
	} catch {
		return null;
	}
}

/*
 * RFC 4034 sections 3.1.8.1 and 6.2: the octets an RRSIG signs over an
 * RRset, its records in canonical form and order, duplicates dropped.
 */
export function signedData(sig: Sig, owner: Name, type: number,
    klass: number, rdatas: Uint8Array[]): Uint8Array {
	return signedSorted(sig, owner, type, klass, sortedSet(rdatas));
}

function sortedSet(rdatas: Uint8Array[]): Uint8Array[] {
	return [...rdatas].sort(cmpBytes).filter((r, i, a) =>
	    i === 0 || cmpBytes(r, a[i - 1]) !== 0);
}

/* The same, of RDATA that sortedSet() has been through. */
function signedSorted(sig: Sig, owner: Name, type: number, klass: number,
    sorted: Uint8Array[]): Uint8Array {
	let o = nameWire(owner);
	if (sig.labels < owner.length)
		o = nameWire([Uint8Array.of(0x2a),
		    ...owner.slice(owner.length - sig.labels)]);
	const parts: Uint8Array[] = [sig.head];
	const t = sig.originalTtl;
	for (const r of sorted) {
		parts.push(o, Uint8Array.of(type >> 8, type & 0xff, klass >> 8,
		    klass & 0xff, t >>> 24, (t >>> 16) & 0xff, (t >>> 8) & 0xff,
		    t & 0xff, r.length >> 8, r.length & 0xff), r);
	}
	return concat(parts);
}

async function verify(k: Key, sig: Sig, data: Uint8Array,
    cache?: Map<Key, CryptoKey | null>): Promise<boolean> {
	const a = ALGOS[sig.algorithm];
	if (a === undefined || k.algorithm !== sig.algorithm ||
	    k.tag !== sig.keyTag)
		return false;
	let ck = cache?.get(k);
	if (ck === undefined) {
		ck = await importKey(k);
		cache?.set(k, ck);
	}
	if (ck === null)
		return false;
	try {
		return await subtle.verify(a.ver, ck, toBuf(sig.signature),
		    toBuf(data));
	} catch {
		return false;
	}
}

/*
 * Is the signature within its validity period at nowMs? RFC 4034
 * section 3.1.5, in serial number arithmetic on 32-bit seconds.
 */
export function sigCurrent(sig: Sig, nowMs: number): boolean {
	const now = Math.floor(nowMs / 1000) % 0x100000000;
	const since = (now - sig.inception + 0x100000000) % 0x100000000;
	const left = (sig.expiration - now + 0x100000000) % 0x100000000;
	return since < 0x80000000 && left < 0x80000000;
}

export interface DnssecResult {
	ok: boolean;
	detail: string;
	/* The key tag of the trust anchor that the DNSKEY RRset chains to. */
	anchor?: number;
}

/*
 * The most keys, or signatures over one RRset, that checkDnssec takes
 * at the apex, since it tries each signature with each key. The root
 * zone has had no more than a handful of either.
 */
const MAX_APEX = 100;

/*
 * Checks that the apex DNSKEY RRset is signed by a key a trust anchor
 * names, and that the apex ZONEMD RRset is signed by a key in that
 * RRset. nowMs, if given, is when the signatures must be current; a
 * zone from an archive is checked without it, since its signatures
 * have long expired.
 */
export async function checkDnssec(rrs: RR[], origin: Name,
    anchors: TrustAnchor[], nowMs: number | null): Promise<DnssecResult> {
	const at = (rr: RR) => compareNames(rr.owner, origin) === 0;
	const rrset = (type: number) => rrs.filter((rr) => at(rr) &&
	    rr.type === type);
	const sigsOver = (type: number) => rrset(RRSIG)
	    .map((rr) => parseSig(rr.rdata))
	    .filter((s): s is Sig => s !== null && s.typeCovered === type);
	const keys = rrset(DNSKEY).map((rr) => parseKey(rr.rdata))
	    .filter((k): k is Key => k !== null && (k.flags & 0x0100) !== 0);
	if (keys.length === 0)
		return { ok: false, detail: "no DNSKEY at the apex" };

	if (keys.length > MAX_APEX || sigsOver(DNSKEY).length > MAX_APEX ||
	    sigsOver(ZONEMD).length > MAX_APEX)
		return { ok: false, detail: "too many keys or signatures at the " +
		    "apex to check" };

	const current = (s: Sig) => nowMs === null || sigCurrent(s, nowMs);
	const dnskeyData = rrset(DNSKEY).map((rr) => rr.rdata);
	let anchor: number | undefined;
	let stale = false;
	for (const s of sigsOver(DNSKEY)) {
		for (const k of keys) {
			if (k.tag !== s.keyTag)
				continue;
			let named = false;
			for (const a of anchors)
				if (await anchorMatches(origin, a, k))
					named = true;
			if (!named)
				continue;
			if (!await verify(k, s, signedData(s, origin, DNSKEY, 1,
			    dnskeyData)))
				continue;
			if (!current(s)) {
				stale = true;
				continue;
			}
			anchor = k.tag;
		}
		if (anchor !== undefined)
			break;
	}
	if (anchor === undefined)
		return { ok: false, detail: stale ?
		    "the DNSKEY RRset's signature is not current" :
		    "no signature over the DNSKEY RRset by a key a trust " +
		    "anchor names" };

	const mdData = rrset(ZONEMD).map((rr) => rr.rdata);
	if (mdData.length === 0)
		return { ok: false, detail: "no ZONEMD to check", anchor };
	stale = false;
	for (const s of sigsOver(ZONEMD))
		for (const k of keys) {
			if ((k.flags & 0x0080) !== 0)
				continue;	/* revoked: signs only DNSKEY */
			if (!await verify(k, s, signedData(s, origin, ZONEMD, 1,
			    mdData)))
				continue;
			if (!current(s)) {
				stale = true;
				continue;
			}
			return { ok: true, anchor, detail: "DNSKEY RRset signed by " +
			    `the key with tag ${anchor}, ZONEMD by the key with ` +
			    `tag ${k.tag}` };
		}
	return { ok: false, anchor, detail: stale ?
	    "the ZONEMD signature is not current" :
	    "no valid signature over the ZONEMD RRset" };
}

/* One RRset, its RDATA sorted once for all the signatures over it. */
interface RRset {
	owner: Name;
	type: number;
	klass: number;
	rdatas: Uint8Array[];
}

const setId = (owner: Name, type: number) =>
    `${hexOf(nameWire(owner))}/${type}`;

/*
 * A zone's RRsets, by setId, and its RRSIG records, each once however
 * often it is repeated.
 */
function gather(rrs: RR[]): { sets: Map<string, RRset>; sigs: RR[] } {
	const sets = new Map<string, RRset>();
	const sigs: RR[] = [];
	const seen = new Set<string>();
	for (const rr of rrs) {
		const k = setId(rr.owner, rr.type);
		if (rr.type === RRSIG) {
			const one = `${k}/${hexOf(rr.rdata)}`;
			if (!seen.has(one))
				sigs.push(rr);
			seen.add(one);
			continue;
		}
		const s = sets.get(k);
		if (s === undefined)
			sets.set(k, { owner: rr.owner, type: rr.type,
			    klass: rr.klass, rdatas: [rr.rdata] });
		else
			s.rdatas.push(rr.rdata);
	}
	for (const s of sets.values())
		s.rdatas = sortedSet(s.rdatas);
	return { sets, sigs };
}

/*
 * The RRsets that a signed root zone must have signatures over, and
 * this one does not: everything at the apex, and DS and NSEC below it.
 * A delegation's NS and glue are not signed (RFC 4035 section 2.2), and
 * an address under no cut, orphan glue, is not held against the zone.
 */
function unsignedSets(sets: Map<string, RRset>, sigs: RR[], origin: Name):
    RRset[] {
	const covered = new Set<string>();
	for (const rr of sigs) {
		const s = parseSig(rr.rdata);
		if (s !== null)
			covered.add(setId(rr.owner, s.typeCovered));
	}
	return [...sets].filter(([k, s]) => !covered.has(k) &&
	    (s.type === DS || s.type === NSEC ||
	    compareNames(s.owner, origin) === 0)).map(([, s]) => s);
}

/*
 * What NSEC says the zone should hold and it does not, or null: every
 * delegation has an NSEC (RFC 4035 section 2.3), and the types it lists
 * are there.
 */
function missingByNsec(sets: Map<string, RRset>, sigs: RR[]):
    string | null {
	const signed = new Set(sigs.map((rr) => hexOf(nameWire(rr.owner))));
	for (const s of sets.values()) {
		if ((s.type === NS || s.type === SOA) &&
		    !sets.has(setId(s.owner, NSEC)))
			return `${nameText(s.owner)} has no NSEC`;
		if (s.type !== NSEC)
			continue;
		for (const r of s.rdatas)
			for (const t of parseNsec(r)?.types ?? [])
				if (t === RRSIG ? !signed.has(hexOf(nameWire(
				    s.owner))) : !sets.has(setId(s.owner, t)))
					return `${nameText(s.owner)} has no ` +
					    `${typeText(t)}, which its NSEC lists`;
	}
	return null;
}

/* An NSEC record's next name, lowercased, and the types its bitmap lists. */
export function parseNsec(w: Uint8Array):
    { next: Name, types: number[] } | null {
	const next: Name = [];
	let p = 0;
	for (;;) {
		if (p >= w.length)
			return null;
		const len = w[p];
		if (len === 0)
			break;
		if (len > 63 || p + 1 + len > w.length)
			return null;
		next.push(w.subarray(p + 1, p + 1 + len));
		p += 1 + len;
	}
	p++;
	const types: number[] = [];
	while (p < w.length) {
		if (p + 2 > w.length)
			return null;
		const win = w[p], len = w[p + 1];
		if (len === 0 || len > 32 || p + 2 + len > w.length)
			return null;
		for (let i = 0; i < len; i++)
			for (let b = 0; b < 8; b++)
				if (w[p + 2 + i] & (0x80 >> b))
					types.push(win * 256 + i * 8 + b);
		p += 2 + len;
	}
	return { next: lower(next.reverse()), types };
}

/*
 * For a zone from before ZONEMD, which has no digest to check: does
 * every signature in it verify, with a key from an apex DNSKEY RRset
 * that a trust anchor's key signs, and is none missing? Validity
 * periods are not checked, since an archived zone's signatures have
 * long expired. A zone with no signatures at all, from before the root
 * was signed, fails.
 */
export async function checkSignatures(rrs: RR[], origin: Name,
    anchors: TrustAnchor[]): Promise<DnssecResult> {
	const first = await checkDnssec(rrs, origin, anchors, null);
	if (first.anchor === undefined)
		return { ok: false, detail: first.detail };
	const keys = rrs.filter((rr) => rr.type === DNSKEY &&
	    compareNames(rr.owner, origin) === 0)
	    .map((rr) => parseKey(rr.rdata))
	    .filter((k): k is Key => k !== null && (k.flags & 0x0100) !== 0);
	const { sets, sigs } = gather(rrs);
	const cache = new Map<Key, CryptoKey | null>();
	let n = 0;
	for (const rr of sigs) {
		const s = parseSig(rr.rdata);
		const set = s === null ? undefined :
		    sets.get(setId(rr.owner, s.typeCovered));
		let good = false;
		if (s !== null && set !== undefined)
			for (const k of keys) {
				if (k.tag !== s.keyTag || ((k.flags & 0x0080) !== 0 &&
				    s.typeCovered !== DNSKEY))
					continue;
				if (await verify(k, s, signedSorted(s, rr.owner,
				    s.typeCovered, set.klass, set.rdatas), cache)) {
					good = true;
					break;
				}
			}
		if (!good)
			return { ok: false, anchor: first.anchor, detail:
			    `the signature over ${nameText(rr.owner)} ` +
			    `${s === null ? "?" : typeText(s.typeCovered)} does not ` +
			    "verify" };
		n++;
	}
	const bare = unsignedSets(sets, sigs, origin);
	const missing = bare.length > 0 ? "there is no signature over " +
	    `${nameText(bare[0].owner)} ${typeText(bare[0].type)}` :
	    missingByNsec(sets, sigs);
	if (missing !== null)
		return { ok: false, anchor: first.anchor, detail: missing };
	return { ok: true, anchor: first.anchor, detail: `all ${n} ` +
	    `signatures verify, the DNSKEY RRset's with the key with tag ` +
	    `${first.anchor}` };
}

function hexOf(b: Uint8Array): string {
	let s = "";
	for (const c of b)
		s += c.toString(16).padStart(2, "0");
	return s;
}

/* One kind of key's signatures in a zone: decision 0013's checks. */
export interface SignerReport {
	total: number;		/* signatures of this kind */
	bad: string[];		/* "OWNER TYPE" of each that does not verify */
	missing: string[];	/* "OWNER TYPE" of each RRset without one */
	unverifiable: string[];	/* algorithms this runtime cannot check */
}

export interface SignatureReport {
	/* Signatures over the apex DNSKEY RRset, the KSK's work. */
	ksk: SignerReport;
	/* Every other signature, the ZSK's work. */
	zsk: SignerReport;
	/* Some signature over the DNSKEY RRset verifies with a key that a
	 * trust anchor names. */
	anchored: boolean;
}

/*
 * Verifies every signature in the zone with the apex's keys, as
 * checkSignatures does, but goes on past a failure and tells the two
 * kinds of key apart, since different people manage them (Joe, 21
 * December 2026). A signature in an algorithm the runtime cannot check
 * is counted apart, never as bad. Validity periods are not checked.
 */
export async function signatureReport(rrs: RR[], origin: Name,
    anchors: TrustAnchor[]): Promise<SignatureReport> {
	const atApex = (rr: RR) => compareNames(rr.owner, origin) === 0;
	const keys = rrs.filter((rr) => rr.type === DNSKEY && atApex(rr))
	    .map((rr) => parseKey(rr.rdata))
	    .filter((k): k is Key => k !== null && (k.flags & 0x0100) !== 0);
	const { sets, sigs } = gather(rrs);
	const named = new Set<Key>();
	for (const k of keys)
		for (const a of anchors)
			if (await anchorMatches(origin, a, k))
				named.add(k);
	const cache = new Map<Key, CryptoKey | null>();
	const out: SignatureReport = { anchored: false,
	    ksk: { total: 0, bad: [], missing: [], unverifiable: [] },
	    zsk: { total: 0, bad: [], missing: [], unverifiable: [] } };
	for (const rr of sigs) {
		const s = parseSig(rr.rdata);
		const dnskey = s !== null && s.typeCovered === DNSKEY && atApex(rr);
		const r = dnskey ? out.ksk : out.zsk;
		r.total++;
		const what = `${nameText(rr.owner)} ` +
		    (s === null ? "RRSIG" : typeText(s.typeCovered));
		const set = s === null ? undefined :
		    sets.get(setId(rr.owner, s.typeCovered));
		if (s === null || set === undefined) {
			r.bad.push(what);
			continue;
		}
		let good = false, unknown = false;
		for (const k of keys) {
			if (k.tag !== s.keyTag || k.algorithm !== s.algorithm ||
			    ((k.flags & 0x0080) !== 0 && !dnskey))
				continue;
			if (ALGOS[s.algorithm] === undefined) {
				unknown = true;
				break;
			}
			if (!cache.has(k))
				cache.set(k, await importKey(k));
			if (cache.get(k) === null) {
				unknown = true;
				continue;
			}
			if (await verify(k, s, signedSorted(s, rr.owner,
			    s.typeCovered, set.klass, set.rdatas), cache)) {
				good = true;
				if (dnskey && named.has(k))
					out.anchored = true;
				break;
			}
		}
		if (good)
			continue;
		if (unknown)
			r.unverifiable.push(algorithmName(s.algorithm));
		else
			r.bad.push(what);
	}
	for (const s of unsignedSets(sets, sigs, origin))
		(s.type === DNSKEY ? out.ksk : out.zsk).missing.push(
		    `${nameText(s.owner)} ${typeText(s.type)}`);
	return out;
}
