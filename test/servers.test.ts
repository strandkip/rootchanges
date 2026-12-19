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

/* Which servers are asked, and in what order. */

import assert from "node:assert/strict";
import { test } from "node:test";
import { type History, RETRY_AFTER_MS, SERVERS, ordered, pollSet,
    standing } from "../src/servers.ts";

const NOW = 1_800_000_000_000;
const MIN = 60_000;
const addr = (name: string, v6 = false) => SERVERS.filter((s) =>
    s.name === name)[v6 ? 1 : 0].address;

test("Every root server by IPv4 and IPv6, and ICANN's two", () => {
	assert.equal(SERVERS.length, 30);
	assert.equal(new Set(SERVERS.map((s) => s.address)).size, 30);
	for (const l of "abcdefghijklm")
		assert.equal(SERVERS.filter((s) =>
		    s.name === `${l}.root-servers.net`).length, 2);
	assert.equal(SERVERS.find((s) => s.name === "e.root-servers.net")!
	    .operator, "NASA");
	assert.equal(SERVERS.find((s) => s.name === "f.root-servers.net")!
	    .operator, "ISC");
});

test("Standing: good, untried, due a retry, or resting", () => {
	assert.equal(standing(undefined, NOW), "untried");
	assert.equal(standing({ lastOk: NOW - MIN }, NOW), "good");
	assert.equal(standing({ lastOk: NOW - MIN, lastFail: NOW - 2 * MIN },
	    NOW), "good");
	assert.equal(standing({ lastOk: NOW - 2 * MIN, lastFail: NOW - MIN },
	    NOW), "resting");
	assert.equal(standing({ lastFail: NOW - RETRY_AFTER_MS }, NOW), "due");
	assert.equal(standing({ lastFail: NOW - RETRY_AFTER_MS + 1 }, NOW),
	    "resting");
});

test("Order: worked most recently, untried, due, resting", () => {
	const h = new Map<string, History>([
		[addr("k.root-servers.net"), { lastOk: NOW - 5 * MIN }],
		[addr("b.root-servers.net"), { lastOk: NOW - MIN }],
		[addr("lax.xfr.dns.icann.org"), { lastFail: NOW - MIN }],
		[addr("e.root-servers.net"), { lastFail: NOW - 2 * RETRY_AFTER_MS }],
		[addr("f.root-servers.net"), { lastFail: NOW - 3 * RETRY_AFTER_MS }],
	]);
	const o = ordered(SERVERS, h, NOW).map((s) => s.address);
	assert.equal(o[0], addr("b.root-servers.net"));
	assert.equal(o[1], addr("k.root-servers.net"));
	assert.equal(o[2], addr("lax.xfr.dns.icann.org", true), "untried next");
	assert.equal(o[o.length - 3], addr("f.root-servers.net"),
	    "longest failed first among those due");
	assert.equal(o[o.length - 2], addr("e.root-servers.net"));
	assert.equal(o[o.length - 1], addr("lax.xfr.dns.icann.org"),
	    "resting last");
});

test("A first poll asks four operators", () => {
	const p = pollSet(SERVERS, new Map(), NOW, 4);
	assert.equal(p.length, 4);
	assert.equal(new Set(p.map((s) => s.operator)).size, 4);
});

test("Later polls: four good ones, spread, and one probe", () => {
	const h = new Map<string, History>();
	for (const s of SERVERS.filter((s) => /^[ajkm]\./.test(s.name)))
		h.set(s.address, { lastOk: NOW - MIN });
	h.set(addr("lax.xfr.dns.icann.org"), { lastFail: NOW - MIN });
	const p = pollSet(SERVERS, h, NOW, 4);
	assert.equal(p.length, 5);
	const good = p.slice(0, 4);
	assert.ok(good.every((s) => h.get(s.address)?.lastOk !== undefined));
	assert.deepEqual(new Set(good.map((s) => s.operator)),
	    new Set(["Verisign", "RIPE NCC", "WIDE"]).add(good[3].operator));
	assert.equal(new Set(good.map((s) => s.operator)).size, 3,
	    "only three operators have worked, so one repeats");
	assert.equal(h.get(p[4].address), undefined, "the probe is untried");
	assert.ok(!p.some((s) => s.address === addr("lax.xfr.dns.icann.org")),
	    "a resting failure is left alone");
});

test("A failure is retried once a day, as the probe", () => {
	const h = new Map<string, History>();
	for (const s of SERVERS)
		h.set(s.address, { lastOk: NOW - MIN });
	h.set(addr("e.root-servers.net"), { lastFail: NOW - RETRY_AFTER_MS });
	h.set(addr("f.root-servers.net"), { lastFail: NOW - MIN });
	const p = pollSet(SERVERS, h, NOW, 4);
	assert.equal(p.length, 5);
	assert.equal(p[4].address, addr("e.root-servers.net"));
	assert.ok(!p.some((s) => s.address === addr("f.root-servers.net")));
});

test("When everything has failed lately, the oldest failures are asked",
    () => {
	const h = new Map<string, History>();
	SERVERS.forEach((s, i) => h.set(s.address, { lastFail: NOW - i * MIN }));
	const p = pollSet(SERVERS, h, NOW, 4);
	assert.equal(p.length, 4);
	assert.equal(p[0].address, SERVERS[SERVERS.length - 1].address);
});
