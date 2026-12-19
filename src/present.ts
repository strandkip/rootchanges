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
 * Records in presentation format, for the full diff and the summaries:
 * the types the root zone holds, in the forms dig prints, and any other
 * type, or RDATA that does not parse, in RFC 3597's generic form.
 */

import { type Name, nameText } from "./name.ts";
import { typeText } from "./rdata.ts";
import { type RR } from "./zone.ts";

class Bad extends Error {}

/* Reads canonical RDATA, whose names are never compressed. */
class Rd {
	b: Uint8Array;
	p = 0;
	constructor(b: Uint8Array) {
		this.b = b;
	}
	need(n: number): void {
		if (this.p + n > this.b.length)
			throw new Bad();
	}
	u8(): number {
		this.need(1);
		return this.b[this.p++];
	}
	u16(): number {
		return (this.u8() << 8) | this.u8();
	}
	u32(): number {
		return this.u16() * 65536 + this.u16();
	}
	bytes(n: number): Uint8Array {
		this.need(n);
		const v = this.b.subarray(this.p, this.p + n);
		this.p += n;
		return v;
	}
	rest(): Uint8Array {
		return this.bytes(this.b.length - this.p);
	}
	name(): string {
		const n: Name = [];
		for (let total = 1;;) {
			const len = this.u8();
			if (len === 0)
				return nameText(n);
			if (len > 63 || (total += len + 1) > 255)
				throw new Bad();
			n.push(this.bytes(len));
		}
	}
	end(): void {
		if (this.p !== this.b.length)
			throw new Bad();
	}
}

export function hexText(b: Uint8Array): string {
	let s = "";
	for (const c of b)
		s += c.toString(16).padStart(2, "0");
	return s.toUpperCase();
}

export function base64(b: Uint8Array): string {
	let s = "";
	for (const c of b)
		s += String.fromCharCode(c);
	return btoa(s);
}

/* RFC 5952. */
export function ipv6(b: Uint8Array): string {
	const g: number[] = [];
	for (let i = 0; i < 16; i += 2)
		g.push((b[i] << 8) | b[i + 1]);
	let best = -1, bestLen = 0;
	for (let i = 0; i < 8;) {
		if (g[i] !== 0) {
			i++;
			continue;
		}
		let j = i;
		while (j < 8 && g[j] === 0)
			j++;
		if (j - i > bestLen && j - i >= 2) {
			best = i;
			bestLen = j - i;
		}
		i = j;
	}
	const h = (a: number[]) => a.map((x) => x.toString(16)).join(":");
	return best < 0 ? h(g) :
	    h(g.slice(0, best)) + "::" + h(g.slice(best + bestLen));
}

/* RRSIG times as YYYYMMDDHHmmSS, UTC (RFC 4034 section 3.2). */
function sigTime(t: number): string {
	return new Date(t * 1000).toISOString().replace(/[-T:]/g, "")
	    .slice(0, 14);
}

function quote(b: Uint8Array): string {
	let s = '"';
	for (const c of b)
		s += c === 0x22 || c === 0x5c ? "\\" + String.fromCharCode(c) :
		    c < 0x20 || c > 0x7e ? "\\" + String(c).padStart(3, "0") :
		    String.fromCharCode(c);
	return s + '"';
}

function bitmap(r: Rd): string[] {
	const types: string[] = [];
	let last = -1;
	while (r.p < r.b.length) {
		const win = r.u8(), len = r.u8();
		if (win <= last || len < 1 || len > 32)
			throw new Bad();
		last = win;
		const bm = r.bytes(len);
		for (let i = 0; i < len; i++)
			for (let bit = 0; bit < 8; bit++)
				if (bm[i] & (0x80 >> bit))
					types.push(typeText(win * 256 + i * 8 + bit));
	}
	return types;
}

function known(type: number, r: Rd): string | null {
	switch (type) {
	case 1:
		return Array.from(r.bytes(4)).join(".");
	case 28:
		return ipv6(r.bytes(16));
	case 2: case 5: case 12:
		return r.name();
	case 6: {
		const m = r.name(), rn = r.name();
		return [m, rn, r.u32(), r.u32(), r.u32(), r.u32(), r.u32()]
		    .join(" ");
	}
	case 15: {
		const pref = r.u16();
		return `${pref} ${r.name()}`;
	}
	case 16: {
		const s: string[] = [];
		while (r.p < r.b.length)
			s.push(quote(r.bytes(r.u8())));
		if (s.length === 0)
			throw new Bad();
		return s.join(" ");
	}
	case 43: {
		const tag = r.u16(), alg = r.u8(), dt = r.u8();
		return `${tag} ${alg} ${dt} ${hexText(r.rest())}`;
	}
	case 46: {
		const covered = typeText(r.u16()), alg = r.u8(), labels = r.u8();
		const ttl = r.u32(), exp = r.u32(), inc = r.u32(), tag = r.u16();
		const signer = r.name();
		return `${covered} ${alg} ${labels} ${ttl} ${sigTime(exp)} ` +
		    `${sigTime(inc)} ${tag} ${signer} ${base64(r.rest())}`;
	}
	case 47: {
		const next = r.name();
		return [next, ...bitmap(r)].join(" ");
	}
	case 48: {
		const flags = r.u16(), proto = r.u8(), alg = r.u8();
		return `${flags} ${proto} ${alg} ${base64(r.rest())}`;
	}
	case 63: {
		const serial = r.u32(), scheme = r.u8(), hash = r.u8();
		return `${serial} ${scheme} ${hash} ${hexText(r.rest())}`;
	}
	}
	return null;
}

/* RDATA in presentation format. */
export function rdataText(type: number, rd: Uint8Array): string {
	try {
		const r = new Rd(rd);
		const t = known(type, r);
		if (t !== null) {
			r.end();
			return t;
		}
	} catch (e) {
		if (!(e instanceof Bad))
			throw e;
	}
	return rd.length === 0 ? "\\# 0" : `\\# ${rd.length} ${hexText(rd)}`;
}

/* A whole record, as a zone file line with tabs, as dig prints. */
export function rrText(rr: RR): string {
	return `${nameText(rr.owner)}\t${rr.ttl}\t` +
	    `${rr.klass === 1 ? "IN" : `CLASS${rr.klass}`}\t` +
	    `${typeText(rr.type)}\t${rdataText(rr.type, rr.rdata)}`;
}
