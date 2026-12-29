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
 * Zones: reading a master file (RFC 1035 section 5) into records in
 * canonical form, which is how everything else here holds them.
 */

import { type Name, ZoneError, lower, nameWire, parseName } from "./name.ts";
import { type Token, canonicalRdata, parseRdata, parseTtl, parseType }
    from "./rdata.ts";

export const CLASS_IN = 1;

/*
 * The most records a zone can have here, from a master file or an AXFR,
 * and the most fields one record can have. The root zone had some
 * 25,000 records in 2026, and none with more than a few dozen fields.
 * Past these, a file is refused before it can use up a Worker's memory.
 */
export const MAX_RECORDS = 200_000;
const MAX_FIELDS = 10_000;

/*
 * One resource record, canonical (RFC 4034 section 6.2): owner and
 * the names in RDATA lowercased.
 */
export interface RR {
	owner: Name;
	type: number;
	klass: number;
	ttl: number;
	rdata: Uint8Array;
}

/* A logical line: its tokens, and whether it began with blank space. */
interface Line {
	tokens: Token[];
	indented: boolean;
	number: number;
}

/*
 * Splits a master file into logical lines, joining what parentheses
 * hold together and dropping comments.
 */
function* lines(text: string): Generator<Line> {
	let tokens: Token[] = [];
	let indented = false;
	let depth = 0;
	let lineNo = 1, start = 1;
	let i = 0;
	const n = text.length;
	let atStart = true;
	while (i < n) {
		if (tokens.length > MAX_FIELDS)
			throw new ZoneError(`line ${start}: more than ` +
			    `${MAX_FIELDS} fields`);
		const c = text[i];
		if (c === "\n") {
			lineNo++;
			i++;
			if (depth === 0) {
				if (tokens.length > 0)
					yield { tokens, indented, number: start };
				tokens = [];
				atStart = true;
			}
			continue;
		}
		if (c === " " || c === "\t" || c === "\r") {
			if (atStart && depth === 0 && tokens.length === 0)
				indented = true;
			atStart = false;
			i++;
			continue;
		}
		if (atStart)
			indented = false;
		if (tokens.length === 0)
			start = lineNo;
		atStart = false;
		if (c === ";") {
			while (i < n && text[i] !== "\n")
				i++;
			continue;
		}
		if (c === "(") {
			depth++;
			i++;
			continue;
		}
		if (c === ")") {
			if (depth === 0)
				throw new ZoneError(`line ${lineNo}: unbalanced )`);
			depth--;
			i++;
			continue;
		}
		if (c === "\"") {
			let s = "";
			i++;
			for (;;) {
				if (i >= n)
					throw new ZoneError(`line ${lineNo}: ` +
					    "unterminated string");
				const d = text[i];
				if (d === "\\" && i + 1 < n) {
					s += d + text[i + 1];
					i += 2;
					continue;
				}
				if (d === "\"")
					break;
				if (d === "\n")
					lineNo++;
				s += d;
				i++;
			}
			i++;
			tokens.push({ text: s, quoted: true });
			continue;
		}
		let s = "";
		while (i < n) {
			const d = text[i];
			if (d === " " || d === "\t" || d === "\r" || d === "\n" ||
			    d === ";" || d === "(" || d === ")" || d === "\"")
				break;
			if (d === "\\" && i + 1 < n) {
				s += d + text[i + 1];
				i += 2;
				continue;
			}
			s += d;
			i++;
		}
		tokens.push({ text: s, quoted: false });
	}
	if (depth !== 0)
		throw new ZoneError(`line ${lineNo}: unbalanced (`);
	if (tokens.length > 0)
		yield { tokens, indented, number: start };
}

const isTtl = (s: string) => /^[0-9]+$/.test(s) ||
    /^(?:[0-9]+[WDHMS])+$/i.test(s);

/*
 * Reads a master file. origin is where relative names start, "." for
 * the root zone. $INCLUDE and $GENERATE are refused: a zone here is
 * one file.
 */
export function parseZone(text: string, origin: Name = []): RR[] {
	const out: RR[] = [];
	let owner: Name | null = null;
	let defaultTtl: number | null = null;
	let lastTtl: number | null = null;
	for (const line of lines(text)) {
		const ts = line.tokens;
		const where = `line ${line.number}`;
		try {
			const first = ts[0].text;
			if (!line.indented && !ts[0].quoted && first.startsWith("$")) {
				const d = first.toUpperCase();
				if (d === "$ORIGIN" && ts.length === 2) {
					origin = parseName(ts[1].text, origin);
					continue;
				}
				if (d === "$TTL" && ts.length === 2) {
					defaultTtl = parseTtl(ts[1].text);
					continue;
				}
				throw new ZoneError(`cannot use ${first}`);
			}
			let i = 0;
			if (!line.indented) {
				owner = parseName(first, origin);
				i = 1;
			}
			if (owner === null)
				throw new ZoneError("no owner name");
			let ttl: number | null = null;
			let klass: number | null = null;
			for (let k = 0; k < 2 && i < ts.length; k++) {
				const t = ts[i].text;
				if (ttl === null && isTtl(t)) {
					ttl = parseTtl(t);
					i++;
				} else if (klass === null && /^(IN|CH|HS|CLASS[0-9]+)$/i
				    .test(t)) {
					const u = t.toUpperCase();
					klass = u === "IN" ? 1 : u === "CH" ? 3 :
					    u === "HS" ? 4 : Number(u.slice(5));
					if (klass > 65535)
						throw new ZoneError(`bad class ${t}`);
					i++;
				}
			}
			if (i >= ts.length)
				throw new ZoneError("no type");
			const type = parseType(ts[i].text);
			if (type === null)
				throw new ZoneError(`unknown type ${ts[i].text}`);
			const rdata = parseRdata(type, ts.slice(i + 1), origin);
			/*
			 * As BIND's master.c has it: a record with no TTL
			 * takes $TTL if there has been one, and otherwise the
			 * last TTL given. Before either, an SOA takes its own
			 * MINIMUM, which then serves as $TTL would; older
			 * root zones from IANA's corpus begin that way.
			 */
			if (ttl === null && defaultTtl === null &&
			    lastTtl === null && type === 6 && rdata.length >= 4)
				defaultTtl = new DataView(rdata.buffer,
				    rdata.byteOffset + rdata.length - 4)
				    .getUint32(0);
			ttl ??= defaultTtl ?? lastTtl;
			if (ttl === null)
				throw new ZoneError("no TTL and no $TTL");
			lastTtl = ttl;
			if (out.length >= MAX_RECORDS)
				throw new ZoneError(`more than ${MAX_RECORDS} records`);
			out.push({ owner: lower(owner), type, klass: klass ?? CLASS_IN,
			    ttl, rdata: canonicalRdata(type, rdata) });
		} catch (e) {
			if (e instanceof ZoneError)
				throw new ZoneError(`${where}: ${e.message}`);
			throw e;
		}
	}
	return out;
}

/* The canonical wire form of a record, TTL included. */
export function rrWire(rr: RR, ttl: number = rr.ttl): Uint8Array {
	const o = nameWire(rr.owner);
	const out = new Uint8Array(o.length + 10 + rr.rdata.length);
	out.set(o);
	let p = o.length;
	out[p++] = rr.type >> 8;
	out[p++] = rr.type & 0xff;
	out[p++] = rr.klass >> 8;
	out[p++] = rr.klass & 0xff;
	out[p++] = ttl >>> 24;
	out[p++] = (ttl >>> 16) & 0xff;
	out[p++] = (ttl >>> 8) & 0xff;
	out[p++] = ttl & 0xff;
	out[p++] = rr.rdata.length >> 8;
	out[p++] = rr.rdata.length & 0xff;
	out.set(rr.rdata, p);
	return out;
}

/* The SOA's serial, or null if there is no SOA at origin. */
export function soaSerial(rrs: RR[], origin: Name = []): number | null {
	for (const rr of rrs) {
		if (rr.type !== 6 || rr.owner.length !== origin.length)
			continue;
		const r = rr.rdata;
		let p = 0;
		for (let k = 0; k < 2; k++) {
			while (p < r.length && r[p] !== 0)
				p += r[p] + 1;
			p++;
		}
		if (p + 4 > r.length)
			return null;
		return ((r[p] << 24) >>> 0) + (r[p + 1] << 16) + (r[p + 2] << 8) +
		    r[p + 3];
	}
	return null;
}

