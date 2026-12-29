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

/* What stands in front of the pages: the cache, and the limit. */

import assert from "node:assert/strict";
import { test } from "node:test";
import { clientKey } from "../src/client.ts";
import { front, type PageCache } from "../src/front.ts";

function world(limit = Infinity) {
	const kept = new Map<string, Response>();
	const seen: string[] = [];
	let made = 0;
	const cache: PageCache = {
		/* As Cloudflare's does, with the zone's Browser Cache TTL. */
		match: async (k) => {
			const r = kept.get(k);
			return r && new Response(r.clone().body, { headers: {
			    ...Object.fromEntries(r.headers),
			    "cache-control": "max-age=14400" } });
		},
		put: async (k, r) => void kept.set(k, r),
	};
	const limiter = { limit: async ({ key }: { key: string }) => {
		seen.push(key);
		return { success: seen.filter((k) => k === key).length <= limit };
	} };
	const ask = (path: string, { method = "GET", from = "192.0.2.1",
	    status = 200, control = "max-age=60" } = {}) => front(new Request(
	    `https://rootchanges.example${path}`, { method, headers: {
	    "cf-connecting-ip": from } }), limiter, cache, () => {},
	    async () => {
		made++;
		return new Response(method === "HEAD" ? null : `page ${made}`,
		    { status, headers: control === "" ? {} :
		    { "cache-control": control } });
	});
	return { ask, seen, kept, made: () => made };
}

test("A page is made once while the cache holds it", async () => {
	const w = world();
	assert.equal(await (await w.ask("/size")).text(), "page 1");
	assert.equal(await (await w.ask("/size?again")).text(), "page 1");
	assert.equal((await w.ask("/size")).headers.get("cache-control"),
	    "max-age=60", "a browser keeps it no longer than the first");
	const head = await w.ask("/size", { method: "HEAD" });
	assert.equal(await head.text(), "");
	assert.equal(head.headers.get("cache-control"), "max-age=60");
	assert.equal(w.made(), 1);
	assert.equal(w.seen.length, 1, "what the cache holds is not counted");
	assert.equal(await (await w.ask("/size.txt")).text(), "page 2");
});

test("Only whole answers that may be kept are", async () => {
	const w = world();
	await w.ask("/none", { status: 404 });
	await w.ask("/plain", { control: "" });
	await w.ask("/zones/x", { control: "max-age=31536000, immutable" });
	await w.ask("/head", { method: "HEAD" });
	await w.ask("/post", { method: "POST", status: 405 });
	assert.equal(w.kept.size, 0);
});

test("A client past its limit is told to wait; others are not", async () => {
	const w = world(2);
	await w.ask("/1");
	await w.ask("/2");
	const r = await w.ask("/3");
	assert.equal(r.status, 429);
	assert.equal(r.headers.get("retry-after"), "60");
	assert.equal(w.made(), 2);
	assert.equal((await w.ask("/1")).status, 200, "the cache still answers");
	assert.equal((await w.ask("/3", { from: "192.0.2.2" })).status, 200);
	/* One IPv6 host can have a whole /64. */
	for (const i of [1, 2])
		await w.ask(`/6${i}`, { from: `2001:db8::${i}` });
	assert.equal((await w.ask("/63", { from: "2001:db8::3" })).status, 429);
	assert.equal((await w.ask("/63", { from: "2001:db8:0:1::3" })).status,
	    200);
});

test("Without a cache or a limiter, or with both failing, pages are served",
    async () => {
	const req = new Request("https://rootchanges.example/");
	const page = async () => new Response("page", { headers: {
	    "cache-control": "max-age=60" } });
	const away = async () => { throw new Error("away"); };
	assert.equal(await (await front(req, undefined, undefined, () => {},
	    page)).text(), "page");
	assert.equal(await (await front(req, { limit: away }, { match: away,
	    put: away }, () => {}, page)).text(), "page");
});

test("A client is an IPv4 address or an IPv6 /64", () => {
	assert.equal(clientKey("192.0.2.1"), "192.0.2.1");
	assert.equal(clientKey("::ffff:192.0.2.1"), "192.0.2.1");
	assert.equal(clientKey("2001:db8::1"), "2001:db8:0:0::/64");
	assert.equal(clientKey("2001:0db8:0:0:1:2:3:4"), "2001:db8:0:0::/64");
	assert.equal(clientKey(null), "unknown");
});
