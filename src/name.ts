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
 * Domain names, held as arrays of labels, most specific first, without
 * the root's empty label. "." is []. Labels keep the case they were
 * written in; lower() makes the canonical form (RFC 4034 section 6.2).
 */

export type Name = Uint8Array[];

export const MAX_NAME = 255;
export const MAX_LABEL = 63;

export class ZoneError extends Error {
	constructor(message: string) {
		super(message);
		this.name = "ZoneError";
	}
}

export function cmpBytes(a: Uint8Array, b: Uint8Array): number {
	const n = Math.min(a.length, b.length);
	for (let i = 0; i < n; i++)
		if (a[i] !== b[i])
			return a[i] - b[i];
	return a.length - b.length;
}

export function lower(n: Name): Name {
	return n.map((l) => {
		let c: Uint8Array | null = null;
		for (let i = 0; i < l.length; i++)
			if (l[i] >= 0x41 && l[i] <= 0x5a) {
				c ??= Uint8Array.from(l);
				c[i] += 32;
			}
		return c ?? l;
	});
}

/* RFC 4034 section 6.1 canonical order. Both names must be lowercased. */
export function compareNames(a: Name, b: Name): number {
	for (let i = 1; i <= Math.min(a.length, b.length); i++) {
		const c = cmpBytes(a[a.length - i], b[b.length - i]);
		if (c !== 0)
			return c;
	}
	return a.length - b.length;
}

/* Is a at or below b? Both lowercased. */
export function isSubdomain(a: Name, b: Name): boolean {
	if (a.length < b.length)
		return false;
	for (let i = 1; i <= b.length; i++)
		if (cmpBytes(a[a.length - i], b[b.length - i]) !== 0)
			return false;
	return true;
}

export function nameWire(n: Name): Uint8Array {
	let len = 1;
	for (const l of n)
		len += l.length + 1;
	const out = new Uint8Array(len);
	let p = 0;
	for (const l of n) {
		out[p++] = l.length;
		out.set(l, p);
		p += l.length;
	}
	out[p] = 0;
	return out;
}

function checkName(n: Name, text: string): Name {
	let len = 1;
	for (const l of n) {
		if (l.length === 0)
			throw new ZoneError(`empty label in ${text}`);
		if (l.length > MAX_LABEL)
			throw new ZoneError(`label too long in ${text}`);
		len += l.length + 1;
	}
	if (len > MAX_NAME)
		throw new ZoneError(`name too long: ${text}`);
	return n;
}

/*
 * A name in presentation format (RFC 1035 section 5.1, with \X and
 * \DDD escapes), relative to origin unless it ends in an unescaped dot.
 * "@" is the origin itself.
 */
export function parseName(text: string, origin: Name): Name {
	if (text === "@")
		return origin;
	if (text === ".")
		return [];
	const labels: Name = [];
	let cur: number[] = [];
	let absolute = false;
	for (let i = 0; i < text.length; i++) {
		const c = text.charCodeAt(i);
		if (c === 0x2e) {
			if (cur.length === 0)
				throw new ZoneError(`empty label in ${text}`);
			labels.push(Uint8Array.from(cur));
			cur = [];
			if (i === text.length - 1)
				absolute = true;
			continue;
		}
		if (c === 0x5c) {
			const d = text.slice(i + 1, i + 4);
			if (/^[0-9]{3}$/.test(d)) {
				const v = Number(d);
				if (v > 255)
					throw new ZoneError(`bad escape in ${text}`);
				cur.push(v);
				i += 3;
			} else if (i + 1 < text.length) {
				cur.push(text.charCodeAt(i + 1));
				i++;
			} else
				throw new ZoneError(`bad escape in ${text}`);
			continue;
		}
		if (c > 0x7e || c < 0x21)
			throw new ZoneError(`bad character in ${text}`);
		cur.push(c);
	}
	if (cur.length > 0)
		labels.push(Uint8Array.from(cur));
	return checkName(absolute ? labels : [...labels, ...origin], text);
}

/* Presentation format, with a final dot; "." for the root. */
export function nameText(n: Name): string {
	if (n.length === 0)
		return ".";
	let s = "";
	for (const l of n) {
		for (const c of l) {
			if (c === 0x2e || c === 0x5c || c === 0x22 || c === 0x28 ||
			    c === 0x29 || c === 0x3b || c === 0x40 || c === 0x24)
				s += "\\" + String.fromCharCode(c);
			else if (c < 0x21 || c > 0x7e)
				s += "\\" + String(c).padStart(3, "0");
			else
				s += String.fromCharCode(c);
		}
		s += ".";
	}
	return s;
}
