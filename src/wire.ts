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
 * DNS messages: writing the two queries this needs (SOA and AXFR, for
 * the root) and reading answers, AXFR's stream of them included, into
 * records in canonical form. Everything from the network is hostile:
 * every read is bounded, compression pointers must point backwards,
 * and anything wrong throws WireError.
 */

import { type Name, MAX_NAME, lower } from "./name.ts";
import { COMPRESSIBLE, LAYOUTS, canonicalRdata } from "./rdata.ts";
import { MAX_RECORDS, type RR, soaSerial } from "./zone.ts";

export class WireError extends Error {
	constructor(message: string) {
		super(message);
		this.name = "WireError";
	}
}

export const SOA = 6, AXFR = 252;

/* A query for the root, with RD clear: these go to authoritative servers. */
export function encodeQuery(id: number, type: number): Uint8Array {
	return Uint8Array.of(id >> 8, id & 0xff, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0,
	    0, type >> 8, type & 0xff, 0, 1);
}

export interface Answer {
	id: number;
	qr: boolean;
	opcode: number;
	aa: boolean;
	tc: boolean;
	rcode: number;
	answers: RR[];
}

class Reader {
	p = 0;
	b: Uint8Array;
	constructor(b: Uint8Array) {
		this.b = b;
	}
	need(n: number): void {
		if (this.p + n > this.b.length)
			throw new WireError("message truncated");
	}
	u8(): number {
		this.need(1);
		return this.b[this.p++];
	}
	u16(): number {
		this.need(2);
		const v = (this.b[this.p] << 8) | this.b[this.p + 1];
		this.p += 2;
		return v;
	}
	u32(): number {
		this.need(4);
		const v = ((this.b[this.p] << 24) >>> 0) +
		    (this.b[this.p + 1] << 16) + (this.b[this.p + 2] << 8) +
		    this.b[this.p + 3];
		this.p += 4;
		return v;
	}
	bytes(n: number): Uint8Array {
		this.need(n);
		const v = this.b.subarray(this.p, this.p + n);
		this.p += n;
		return v;
	}
	/* A name, following compression pointers strictly backwards. */
	name(): Name {
		const labels: Name = [];
		let len = 1;
		let p = this.p;
		let jumped = false;
		let limit = p;
		for (;;) {
			if (p >= this.b.length)
				throw new WireError("name runs off the message");
			const c = this.b[p];
			if ((c & 0xc0) === 0xc0) {
				if (p + 1 >= this.b.length)
					throw new WireError("name runs off the message");
				const to = ((c & 0x3f) << 8) | this.b[p + 1];
				if (to >= limit)
					throw new WireError("compression pointer forwards");
				if (!jumped)
					this.p = p + 2;
				jumped = true;
				limit = to;
				p = to;
				continue;
			}
			if ((c & 0xc0) !== 0)
				throw new WireError("unknown label type");
			if (c === 0) {
				if (!jumped)
					this.p = p + 1;
				return labels;
			}
			if (p + 1 + c > this.b.length)
				throw new WireError("name runs off the message");
			len += c + 1;
			if (len > MAX_NAME)
				throw new WireError("name too long");
			labels.push(this.b.slice(p + 1, p + 1 + c));
			p += 1 + c;
		}
	}
}

function wireName(n: Name): number[] {
	const out: number[] = [];
	for (const l of n)
		out.push(l.length, ...l);
	out.push(0);
	return out;
}

/*
 * RDATA as the message has it, with any compressed names written out,
 * for the types whose names may be compressed.
 */
function readRdata(r: Reader, type: number, rdlen: number): Uint8Array {
	const end = r.p + rdlen;
	if (end > r.b.length)
		throw new WireError("RDATA runs off the message");
	const layout = LAYOUTS[type];
	if (layout === undefined || !COMPRESSIBLE.has(type))
		return r.bytes(rdlen).slice();
	const out: number[] = [];
	for (const f of layout) {
		if (f === "*") {
			if (r.p > end)
				throw new WireError("RDATA overruns its length");
			out.push(...r.bytes(end - r.p));
			break;
		}
		if (f === "n")
			out.push(...wireName(r.name()));
		else if (f === "s") {
			const n = r.u8();
			out.push(n, ...r.bytes(n));
		} else
			out.push(...r.bytes(Number(f)));
		if (r.p > end)
			throw new WireError("RDATA overruns its length");
	}
	if (r.p !== end)
		throw new WireError("RDATA length disagrees with its contents");
	return Uint8Array.from(out);
}

/* Reads a message, keeping the answer section. */
export function decodeAnswer(buf: Uint8Array): Answer {
	const r = new Reader(buf);
	const id = r.u16();
	const flags = r.u16();
	const qd = r.u16(), an = r.u16();
	r.u16();
	r.u16();
	for (let i = 0; i < qd; i++) {
		r.name();
		r.u16();
		r.u16();
	}
	const answers: RR[] = [];
	for (let i = 0; i < an; i++) {
		const owner = lower(r.name());
		const type = r.u16(), klass = r.u16(), ttl = r.u32();
		const rdlen = r.u16();
		let rdata: Uint8Array;
		try {
			rdata = canonicalRdata(type, readRdata(r, type, rdlen));
		} catch (e) {
			if (e instanceof WireError)
				throw e;
			throw new WireError(e instanceof Error ? e.message : String(e));
		}
		answers.push({ owner, type, klass, ttl, rdata });
	}
	return {
		id, qr: (flags & 0x8000) !== 0, opcode: (flags >> 11) & 0xf,
		aa: (flags & 0x0400) !== 0, tc: (flags & 0x0200) !== 0,
		rcode: flags & 0xf, answers,
	};
}

const RCODES = ["NOERROR", "FORMERR", "SERVFAIL", "NXDOMAIN", "NOTIMP",
    "REFUSED", "YXDOMAIN", "YXRRSET", "NXRRSET", "NOTAUTH", "NOTZONE"];

export function rcodeText(r: number): string {
	return RCODES[r] ?? `RCODE${r}`;
}

/*
 * The root SOA's serial from an answer to encodeQuery(id, SOA), which
 * must be authoritative: a resolver's cached SOA may be a day old.
 */
export function soaFromAnswer(buf: Uint8Array, id: number): number {
	const a = decodeAnswer(buf);
	if (a.id !== id || !a.qr)
		throw new WireError("answer does not match the query");
	if (a.rcode !== 0)
		throw new WireError(`answered ${rcodeText(a.rcode)}`);
	if (!a.aa)
		throw new WireError("answer is not authoritative");
	const s = soaSerial(a.answers.filter((rr) => rr.klass === 1));
	if (s === null)
		throw new WireError("no root SOA in the answer");
	return s;
}

/*
 * Collects an AXFR (RFC 5936 section 2.2) from its messages, given one
 * at a time: done() says whether the closing SOA has come, and records()
 * then gives the zone, its SOA once.
 */
export class Axfr {
	private rrs: RR[] = [];
	private closed = false;
	private id: number;
	constructor(id: number) {
		this.id = id;
	}

	add(buf: Uint8Array): void {
		if (this.closed)
			throw new WireError("message after the closing SOA");
		const a = decodeAnswer(buf);
		if (a.id !== this.id || !a.qr)
			throw new WireError("message does not match the query");
		if (a.rcode !== 0)
			throw new WireError(`AXFR answered ${rcodeText(a.rcode)}`);
		for (const rr of a.answers) {
			const apexSoa = rr.type === SOA && rr.owner.length === 0;
			if (this.rrs.length === 0 && !apexSoa)
				throw new WireError("AXFR does not start with the SOA");
			if (this.closed)
				throw new WireError("records after the closing SOA");
			if (apexSoa && this.rrs.length > 0) {
				this.closed = true;
				continue;
			}
			if (this.rrs.length >= MAX_RECORDS)
				throw new WireError(`more than ${MAX_RECORDS} records`);
			this.rrs.push(rr);
		}
	}
	done(): boolean {
		return this.closed;
	}
	records(): RR[] {
		if (!this.closed)
			throw new WireError("AXFR ended before the closing SOA");
		return this.rrs;
	}
}
