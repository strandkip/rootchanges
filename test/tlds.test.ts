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

/* The snapshot of TLD types from IANA's root zone database. */

import assert from "node:assert/strict";
import { test } from "node:test";
import { byName, parseIndex, render } from "../tools/tlds.ts";
import { TLD_TYPES } from "../src/tlds.ts";

/* Rows as the index has them, trimmed. */
const row = (tld: string, status: string, type: string) =>
    `<tr><td><a href="/domains/root/db/${tld}"> .${tld} <span><img alt ` +
    `src="x.svg"></span></a></td><td><span class="index-label"> <span>` +
    `<img alt src="c.svg"> </span> ${status} </span></td><td><span ` +
    `class="index-label"> <span><img alt src="d.svg"></span> ${type} ` +
    `</span></td><td class="col-manager">M</td><td>Latn</td><td>Latin` +
    `</td><td>en||${tld}</td></tr>`;

function page(extra: string[]): string {
	const rows = [...extra];
	for (let i = 0; i < 1000; i++)
		rows.push(row(`g${i}x`, "Active", "Generic"));
	return `<table><thead><tr><th>TLD</th></tr></thead><tbody>` +
	    `${rows.join("")}</tbody></table>`;
}

test("The index's types are read, and only the odd ones kept", () => {
	const t = parseIndex(page([row("nl", "Active", "Country Code"),
	    row("arpa", "Active", "Special Use"),
	    row("xn--p1ai", "Active", "Country Code"),
	    row("xn--zckzah", "Retired", "Test"),
	    row("yu", "Retired", "Country Code")]));
	assert.equal(t.size, 1005);
	assert.equal(t.get("nl"), "cc");
	assert.equal(t.get("arpa"), "special");
	assert.equal(t.get("xn--zckzah"), "test");
	const out = render(t, "2026-12-19");
	assert.match(out, /on 2026-12-19,\n \* from 1005 TLDs/);
	assert.match(out, /= \{\n\t"arpa": "special",\n\t"xn--p1ai": "cc",\n\t"xn--zckzah": "test",\n\};\n$/);
	assert.match(out, /^\/\*\n \* Copyright/);
});

test("The index is refused if it looks wrong", () => {
	assert.throws(() => parseIndex(page([row("zz", "Active", "Galactic")])),
	    /\.zz: unknown type "Galactic"/);
	assert.throws(() => parseIndex(row("nl", "Active", "Country Code")),
	    /only 1 TLDs/);
});

test("The snapshot holds only what the names would get wrong", () => {
	const odd = Object.entries(TLD_TYPES);
	assert.ok(odd.length > 70);
	for (const [tld, type] of odd)
		assert.notEqual(type, byName(tld), tld);
	assert.equal(TLD_TYPES.arpa, "special");
});
