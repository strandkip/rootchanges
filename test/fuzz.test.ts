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
 * Fuzzing: mangled messages and master files must be refused with
 * WireError or ZoneError, never anything else. ROOTCHANGES_FUZZ sets
 * how many of each (make fuzz).
 */

import assert from "node:assert/strict";
import { test } from "node:test";
import { ZoneError } from "../src/name.ts";
import { Axfr, WireError, decodeAnswer } from "../src/wire.ts";
import { parseZone } from "../src/zone.ts";
import { baseZone, message } from "./helpers.ts";

const N = Number(process.env.ROOTCHANGES_FUZZ ?? "2000");

/* A small deterministic generator, so that a failure can be repeated. */
function rng(seed: number): () => number {
	let s = seed >>> 0;
	return () => {
		s ^= s << 13;
		s >>>= 0;
		s ^= s >>> 17;
		s ^= s << 5;
		s >>>= 0;
		return s / 0x100000000;
	};
}

test("Mangled messages throw only WireError", () => {
	const r = rng(1);
	const base = message(9, 0x8400, parseZone(baseZone(7)), { type: 252 });
	for (let i = 0; i < N; i++) {
		const m = Uint8Array.from(base.subarray(0,
		    Math.floor(r() * (base.length + 1))));
		const flips = 1 + Math.floor(r() * 4);
		for (let k = 0; k < flips && m.length > 0; k++)
			m[Math.floor(r() * m.length)] = Math.floor(r() * 256);
		try {
			decodeAnswer(m);
			new Axfr(9).add(m);
		} catch (e) {
			assert.ok(e instanceof WireError, `case ${i}: ${e}`);
		}
	}
});

test("Mangled master files throw only ZoneError", () => {
	const r = rng(2);
	const base = baseZone(7) + "x. 1 IN TXT \"a\\\"b\" ( c )\n";
	const alphabet = " \t\n;()\"\\.$@0123456789abcdefxyzINA:#-";
	for (let i = 0; i < N; i++) {
		const c = base.split("");
		const edits = 1 + Math.floor(r() * 6);
		for (let k = 0; k < edits; k++) {
			const p = Math.floor(r() * c.length);
			const ch = alphabet[Math.floor(r() * alphabet.length)];
			if (r() < 0.5)
				c[p] = ch;
			else
				c.splice(p, r() < 0.5 ? 1 : 0, ch);
		}
		try {
			parseZone(c.join(""));
		} catch (e) {
			assert.ok(e instanceof ZoneError, `case ${i}: ${e}`);
		}
	}
});
