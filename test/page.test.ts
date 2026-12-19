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

/* The front page, and where revisions are kept. */

import assert from "node:assert/strict";
import { test } from "node:test";
import { CSP, frontPage } from "../src/page.ts";
import { type Revision } from "../src/poll.ts";
import { SERVERS } from "../src/servers.ts";
import { gzip, objectKey } from "../src/store.ts";
import { gunzipSync } from "node:zlib";

const rev = (serial: number, kind: "zone" | "axfr"): Revision => ({
	serial, sha256: "ab".repeat(32), kind, source: "x", fetchedAt: 0,
	size: 1, verified: true, detail: "", zonemd: null, anchor: null,
	provenance: "fetched",
});

test("Revisions are kept by year and serial", () => {
	assert.equal(objectKey(rev(2026121900, "zone"), true, false),
	    "zones/2026/2026121900.zone.gz");
	assert.equal(objectKey(rev(2026121900, "axfr"), true, false),
	    "zones/2026/2026121900.axfr.gz");
	assert.equal(objectKey(rev(2026121900, "zone"), false, false),
	    "zones/2026/2026121900-abababababababab.zone.gz");
	assert.equal(objectKey(rev(2026121900, "zone"), true, true),
	    `quarantine/2026121900-${"ab".repeat(32)}.zone.gz`);
	assert.equal(objectKey(rev(42, "zone"), true, false),
	    "zones/other/42.zone.gz");
});

test("gzip round trips", async () => {
	const b = new TextEncoder().encode(". 1 IN SOA x. y. 1 2 3 4 5\n");
	assert.deepEqual(new Uint8Array(gunzipSync(await gzip(b))), b);
});

const page = frontPage({
	revisions: [{ serial: 2026121900, kind: "zone",
	    source: "<script>alert(1)</script>", fetchedAt: Date.UTC(2026, 11,
	    19, 12), size: 2_300_000, verified: true, detail: "",
	    object: "zones/2026/2026121900.zone.gz", quarantined: false }],
	count: 1,
	servers: SERVERS.map((server) => ({ server, h: undefined })),
	problems: [{ at: 0, text: "a & b" }],
	now: 0,
});

test("The front page escapes what it shows and runs no script", () => {
	assert.ok(!/<script/i.test(page));
	assert.match(page, /&lt;script&gt;/);
	assert.match(page, /a &amp; b/);
	assert.match(page, /href="\/zones\/2026\/2026121900.zone.gz"/);
	assert.match(CSP, /default-src 'none'/);
	assert.ok(!/script-src/.test(CSP));
});

test("The front page gets E and F right", () => {
	assert.match(page, /Cloudflare provides additional infrastructure that\s+supports them/);
	assert.match(page, /E is run by NASA, F by ISC/);
	assert.ok(!/Cloudflare (runs|operates)/.test(page));
});
