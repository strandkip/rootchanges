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
 * RDATA: from presentation format to wire format, for the types a root
 * zone has held and a few more, and RFC 3597's generic form for the
 * rest; and the layout of each type's RDATA, so that names in it can be
 * decompressed (from a message) and lowercased (for canonical form).
 */

import { type Name, ZoneError, nameWire, parseName } from "./name.ts";

/* A token of a master file: its text, and whether it was quoted. */
export interface Token {
	text: string;
	quoted: boolean;
}

export const TYPES: { [name: string]: number } = {
	A: 1, NS: 2, MD: 3, MF: 4, CNAME: 5, SOA: 6, MB: 7, MG: 8, MR: 9,
	NULL: 10, WKS: 11, PTR: 12, HINFO: 13, MINFO: 14, MX: 15, TXT: 16,
	RP: 17, AFSDB: 18, SIG: 24, KEY: 25, AAAA: 28, LOC: 29, NXT: 30,
	SRV: 33, NAPTR: 35, KX: 36, CERT: 37, A6: 38, DNAME: 39, OPT: 41,
	DS: 43, SSHFP: 44, RRSIG: 46, NSEC: 47, DNSKEY: 48, DHCID: 49,
	NSEC3: 50, NSEC3PARAM: 51, TLSA: 52, SMIMEA: 53, HIP: 55, CDS: 59,
	CDNSKEY: 60, OPENPGPKEY: 61, CSYNC: 62, ZONEMD: 63, SVCB: 64,
	HTTPS: 65, SPF: 99, TKEY: 249, TSIG: 250, IXFR: 251, AXFR: 252,
	ANY: 255, URI: 256, CAA: 257,
};

export const TYPE_NAMES: { [n: number]: string } = Object.fromEntries(
    Object.entries(TYPES).map(([k, v]) => [v, k]));

export function typeText(t: number): string {
	return TYPE_NAMES[t] ?? `TYPE${t}`;
}

export function parseType(s: string): number | null {
	const u = s.toUpperCase();
	if (TYPES[u] !== undefined)
		return TYPES[u];
	const m = /^TYPE([0-9]{1,5})$/.exec(u);
	if (m !== null && Number(m[1]) <= 65535)
		return Number(m[1]);
	return null;
}

/*
 * The layout of RDATA that holds names: "n" a name, "2" "4" "6" "18"
 * that many fixed octets, "s" a character string, "*" the rest. These
 * are the types whose names may be compressed in a message (RFC 3597
 * section 4) or must be lowercased in canonical form (RFC 4034 section
 * 6.2, as RFC 6840 section 5.1 left it: not NSEC).
 */
export const LAYOUTS: { [type: number]: string[] } = {
	2: ["n"], 3: ["n"], 4: ["n"], 5: ["n"], 7: ["n"], 8: ["n"], 9: ["n"],
	12: ["n"], 39: ["n"],
	6: ["n", "n", "*"],
	14: ["n", "n"],
	15: ["2", "n"], 18: ["2", "n"], 36: ["2", "n"],
	17: ["n", "n"],
	33: ["6", "n"],
	35: ["4", "s", "s", "s", "n"],
	24: ["18", "n", "*"], 46: ["18", "n", "*"],
	30: ["n", "*"],
};

/* Types whose names a message may compress (RFC 3597 section 4). */
export const COMPRESSIBLE = new Set([2, 3, 4, 5, 6, 7, 8, 9, 12, 14, 15]);

/*
 * The names in canonical RDATA, lowercased; other types unchanged.
 * Throws ZoneError if the RDATA does not fit its layout.
 */
export function canonicalRdata(type: number, rd: Uint8Array): Uint8Array {
	const layout = LAYOUTS[type];
	if (layout === undefined)
		return rd;
	let out: Uint8Array | null = null;
	let p = 0;
	for (const f of layout) {
		if (f === "*")
			return out ?? rd;
		if (f === "n") {
			for (;;) {
				if (p >= rd.length)
					throw new ZoneError(`truncated ${typeText(type)}`);
				const len = rd[p];
				if (len === 0) {
					p++;
					break;
				}
				if (len > 63 || p + 1 + len > rd.length)
					throw new ZoneError(`bad name in ${typeText(type)}`);
				for (let i = p + 1; i <= p + len; i++)
					if (rd[i] >= 0x41 && rd[i] <= 0x5a) {
						out ??= Uint8Array.from(rd);
						out[i] = rd[i] + 32;
					}
				p += 1 + len;
			}
		} else if (f === "s") {
			if (p >= rd.length || p + 1 + rd[p] > rd.length)
				throw new ZoneError(`truncated ${typeText(type)}`);
			p += 1 + rd[p];
		} else {
			p += Number(f);
			if (p > rd.length)
				throw new ZoneError(`truncated ${typeText(type)}`);
		}
	}
	if (p !== rd.length)
		throw new ZoneError(`trailing octets in ${typeText(type)}`);
	return out ?? rd;
}

/* Builds RDATA from parts. */
class Out {
	parts: number[] = [];
	u8(v: number): void {
		this.parts.push(v & 0xff);
	}
	u16(v: number): void {
		this.parts.push((v >> 8) & 0xff, v & 0xff);
	}
	u32(v: number): void {
		this.parts.push((v >>> 24) & 0xff, (v >>> 16) & 0xff,
		    (v >>> 8) & 0xff, v & 0xff);
	}
	bytes(b: Uint8Array | number[]): void {
		for (const c of b)
			this.parts.push(c);
	}
	done(): Uint8Array {
		if (this.parts.length > 65535)
			throw new ZoneError("RDATA too long");
		return Uint8Array.from(this.parts);
	}
}

function uint(s: string, max: number, what: string): number {
	if (!/^[0-9]+$/.test(s) || Number(s) > max)
		throw new ZoneError(`bad ${what}: ${s}`);
	return Number(s);
}

/*
 * A TTL or SOA timer: seconds, or BIND's units (1W2D3H4M5S), as
 * master files have often been written.
 */
export function parseTtl(s: string): number {
	if (/^[0-9]+$/.test(s)) {
		const v = Number(s);
		if (v > 0xffffffff)
			throw new ZoneError(`bad TTL: ${s}`);
		return v;
	}
	const m = /^(?:[0-9]+[WDHMS])+$/i.exec(s);
	if (m === null)
		throw new ZoneError(`bad TTL: ${s}`);
	const unit: { [u: string]: number } =
	    { W: 604800, D: 86400, H: 3600, M: 60, S: 1 };
	let v = 0;
	for (const [, n, u] of s.matchAll(/([0-9]+)([WDHMS])/gi))
		v += Number(n) * unit[u.toUpperCase()];
	if (v > 0xffffffff)
		throw new ZoneError(`bad TTL: ${s}`);
	return v;
}

function ipv4(s: string): number[] {
	const m = /^([0-9]{1,3})\.([0-9]{1,3})\.([0-9]{1,3})\.([0-9]{1,3})$/
	    .exec(s);
	if (m === null)
		throw new ZoneError(`bad IPv4 address: ${s}`);
	const out = m.slice(1).map(Number);
	if (out.some((v) => v > 255))
		throw new ZoneError(`bad IPv4 address: ${s}`);
	return out;
}

function ipv6(s: string): number[] {
	let head = s, tail4: number[] = [];
	const dot = s.lastIndexOf(":");
	if (s.includes(".")) {
		tail4 = ipv4(s.slice(dot + 1));
		head = s.slice(0, dot + 1) + "0:0";
	}
	const halves = head.split("::");
	if (halves.length > 2)
		throw new ZoneError(`bad IPv6 address: ${s}`);
	const groups = (h: string) => h === "" ? [] : h.split(":");
	const a = groups(halves[0]), b = halves.length === 2 ?
	    groups(halves[1]) : [];
	const fill = 8 - a.length - b.length;
	if ((halves.length === 2 && fill < 1) ||
	    (halves.length === 1 && fill !== 0))
		throw new ZoneError(`bad IPv6 address: ${s}`);
	const all = [...a, ...Array(halves.length === 2 ? fill : 0).fill("0"),
	    ...b];
	const out: number[] = [];
	for (const g of all) {
		if (!/^[0-9a-fA-F]{1,4}$/.test(g))
			throw new ZoneError(`bad IPv6 address: ${s}`);
		const v = parseInt(g, 16);
		out.push(v >> 8, v & 0xff);
	}
	if (tail4.length === 4)
		out.splice(12, 4, ...tail4);
	return out;
}

export function hexBytes(s: string): number[] {
	if (s.length % 2 !== 0 || !/^[0-9a-fA-F]*$/.test(s))
		throw new ZoneError("bad hexadecimal");
	const out: number[] = [];
	for (let i = 0; i < s.length; i += 2)
		out.push(parseInt(s.slice(i, i + 2), 16));
	return out;
}

export function base64Bytes(s: string): number[] {
	if (!/^[A-Za-z0-9+/]*={0,2}$/.test(s) || s.length % 4 !== 0)
		throw new ZoneError("bad base64");
	const bin = atob(s);
	const out: number[] = [];
	for (let i = 0; i < bin.length; i++)
		out.push(bin.charCodeAt(i));
	return out;
}

const B32 = "0123456789ABCDEFGHIJKLMNOPQRSTUV";

function base32hexBytes(s: string): number[] {
	const out: number[] = [];
	let bits = 0, acc = 0;
	for (const ch of s.toUpperCase()) {
		const v = B32.indexOf(ch);
		if (v < 0)
			throw new ZoneError("bad base32hex");
		acc = (acc << 5) | v;
		bits += 5;
		if (bits >= 8) {
			bits -= 8;
			out.push((acc >> bits) & 0xff);
		}
	}
	if (bits >= 5 || (acc & ((1 << bits) - 1)) !== 0)
		throw new ZoneError("bad base32hex");
	return out;
}

/* A <character-string>, with \X and \DDD escapes. */
function charString(t: Token): number[] {
	const out: number[] = [];
	const s = t.text;
	for (let i = 0; i < s.length; i++) {
		const c = s.charCodeAt(i);
		if (c === 0x5c) {
			const d = s.slice(i + 1, i + 4);
			if (/^[0-9]{3}$/.test(d) && Number(d) <= 255) {
				out.push(Number(d));
				i += 3;
			} else if (i + 1 < s.length) {
				out.push(s.charCodeAt(i + 1));
				i++;
			} else
				throw new ZoneError("bad escape in string");
			continue;
		}
		if (c > 0xff)
			throw new ZoneError("non-ASCII character in string");
		out.push(c);
	}
	if (out.length > 255)
		throw new ZoneError("character string too long");
	return [out.length, ...out];
}

/* RRSIG times: YYYYMMDDHHmmSS, or seconds (RFC 4034 section 3.2). */
function sigTime(s: string): number {
	const m = /^([0-9]{4})([0-9]{2})([0-9]{2})([0-9]{2})([0-9]{2})([0-9]{2})$/
	    .exec(s);
	if (m === null)
		return uint(s, 0xffffffff, "signature time");
	const t = Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]),
	    Number(m[4]), Number(m[5]), Number(m[6])) / 1000;
	return ((t % 0x100000000) + 0x100000000) % 0x100000000;
}

function typeBitmap(ts: Token[]): number[] {
	const types = new Set<number>();
	for (const t of ts) {
		const v = parseType(t.text);
		if (v === null)
			throw new ZoneError(`unknown type in bitmap: ${t.text}`);
		types.add(v);
	}
	const out: number[] = [];
	const sorted = [...types].sort((a, b) => a - b);
	for (let w = 0; w < 256; w++) {
		const inw = sorted.filter((t) => t >> 8 === w);
		if (inw.length === 0)
			continue;
		const len = ((inw[inw.length - 1] & 0xff) >> 3) + 1;
		const bits = new Array(len).fill(0);
		for (const t of inw)
			bits[(t & 0xff) >> 3] |= 0x80 >> (t & 7);
		out.push(w, len, ...bits);
	}
	return out;
}

/*
 * RDATA from its tokens. Names in it are relative to origin. Throws
 * ZoneError for anything malformed or a type it cannot write, which
 * must then be given in RFC 3597's form.
 */
export function parseRdata(type: number, ts: Token[], origin: Name):
    Uint8Array {
	const o = new Out();
	const want = (n: number) => {
		if (ts.length !== n)
			throw new ZoneError(`${typeText(type)} wants ${n} fields, ` +
			    `has ${ts.length}`);
	};
	const atLeast = (n: number) => {
		if (ts.length < n)
			throw new ZoneError(`${typeText(type)} wants at least ` +
			    `${n} fields`);
	};
	const name = (t: Token) => nameWire(parseName(t.text, origin));
	const rest = (from: number) => ts.slice(from).map((t) => t.text)
	    .join("");

	if (ts.length > 0 && ts[0].text === "\\#" && !ts[0].quoted) {
		atLeast(2);
		const len = uint(ts[1].text, 65535, "RDATA length");
		const b = hexBytes(rest(2));
		if (b.length !== len)
			throw new ZoneError("RFC 3597 RDATA length disagrees");
		return Uint8Array.from(b);
	}
	switch (type) {
	case 1:
		want(1);
		o.bytes(ipv4(ts[0].text));
		break;
	case 28:
		want(1);
		o.bytes(ipv6(ts[0].text));
		break;
	case 2: case 3: case 4: case 5: case 7: case 8: case 9: case 12:
	case 39:
		want(1);
		o.bytes(name(ts[0]));
		break;
	case 6:
		want(7);
		o.bytes(name(ts[0]));
		o.bytes(name(ts[1]));
		o.u32(uint(ts[2].text, 0xffffffff, "serial"));
		for (let i = 3; i < 7; i++)
			o.u32(parseTtl(ts[i].text));
		break;
	case 13:
		want(2);
		o.bytes(charString(ts[0]));
		o.bytes(charString(ts[1]));
		break;
	case 15:
		want(2);
		o.u16(uint(ts[0].text, 65535, "preference"));
		o.bytes(name(ts[1]));
		break;
	case 16: case 99:
		atLeast(1);
		for (const t of ts)
			o.bytes(charString(t));
		break;
	case 33:
		want(4);
		for (let i = 0; i < 3; i++)
			o.u16(uint(ts[i].text, 65535, "SRV field"));
		o.bytes(name(ts[3]));
		break;
	case 35:
		want(6);
		o.u16(uint(ts[0].text, 65535, "order"));
		o.u16(uint(ts[1].text, 65535, "preference"));
		for (let i = 2; i < 5; i++)
			o.bytes(charString(ts[i]));
		o.bytes(name(ts[5]));
		break;
	case 43: case 59:
		atLeast(4);
		o.u16(uint(ts[0].text, 65535, "key tag"));
		o.u8(uint(ts[1].text, 255, "algorithm"));
		o.u8(uint(ts[2].text, 255, "digest type"));
		o.bytes(hexBytes(rest(3)));
		break;
	case 48: case 60: case 25:
		atLeast(4);
		o.u16(uint(ts[0].text, 65535, "flags"));
		o.u8(uint(ts[1].text, 255, "protocol"));
		o.u8(uint(ts[2].text, 255, "algorithm"));
		o.bytes(base64Bytes(rest(3)));
		break;
	case 46: case 24: {
		atLeast(9);
		const covered = parseType(ts[0].text);
		if (covered === null)
			throw new ZoneError(`unknown type covered: ${ts[0].text}`);
		o.u16(covered);
		o.u8(uint(ts[1].text, 255, "algorithm"));
		o.u8(uint(ts[2].text, 255, "labels"));
		o.u32(parseTtl(ts[3].text));
		o.u32(sigTime(ts[4].text));
		o.u32(sigTime(ts[5].text));
		o.u16(uint(ts[6].text, 65535, "key tag"));
		o.bytes(name(ts[7]));
		o.bytes(base64Bytes(rest(8)));
		break;
	}
	case 47:
		atLeast(1);
		o.bytes(name(ts[0]));
		o.bytes(typeBitmap(ts.slice(1)));
		break;
	case 50: {
		atLeast(5);
		o.u8(uint(ts[0].text, 255, "hash algorithm"));
		o.u8(uint(ts[1].text, 255, "flags"));
		o.u16(uint(ts[2].text, 65535, "iterations"));
		const salt = ts[3].text === "-" ? [] : hexBytes(ts[3].text);
		o.u8(salt.length);
		o.bytes(salt);
		const next = base32hexBytes(ts[4].text);
		o.u8(next.length);
		o.bytes(next);
		o.bytes(typeBitmap(ts.slice(5)));
		break;
	}
	case 51: {
		want(4);
		o.u8(uint(ts[0].text, 255, "hash algorithm"));
		o.u8(uint(ts[1].text, 255, "flags"));
		o.u16(uint(ts[2].text, 65535, "iterations"));
		const salt = ts[3].text === "-" ? [] : hexBytes(ts[3].text);
		o.u8(salt.length);
		o.bytes(salt);
		break;
	}
	case 63:
		atLeast(4);
		o.u32(uint(ts[0].text, 0xffffffff, "serial"));
		o.u8(uint(ts[1].text, 255, "scheme"));
		o.u8(uint(ts[2].text, 255, "hash algorithm"));
		o.bytes(hexBytes(rest(3)));
		break;
	default:
		throw new ZoneError(`cannot read ${typeText(type)} RDATA; ` +
		    "write it in RFC 3597's form");
	}
	return o.done();
}

