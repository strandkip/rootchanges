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

/* The site's icon: built from art/, and linked from every page and feed. */

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { revisionsFeed } from "../src/feed.ts";
import { ICON_DATA } from "../src/icons.data.ts";
import { FEED_ICON, ICON_LINKS, ICONS } from "../src/icons.ts";
import { render } from "../tools/icons.ts";

test("The icon's module is what art/ makes", () => {
	assert.equal(readFileSync("src/icons.data.ts", "utf8"), render(),
	    "run make icons, and commit both");
	assert.equal(ICON_DATA.svg, readFileSync("art/rootchanges-avatar.svg",
	    "utf8"));
});

test("The icons served are what they say", () => {
	const png = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
	const touch = ICONS["/apple-touch-icon.png"];
	assert.equal(touch.type, "image/png");
	assert.deepEqual([...(touch.body as Uint8Array).slice(0, 8)], png);
	/* 180 by 180, from the PNG's header. */
	const v = new DataView((touch.body as Uint8Array).buffer);
	assert.deepEqual([v.getUint32(16), v.getUint32(20)], [180, 180]);
	const ico = ICONS["/favicon.ico"].body as Uint8Array;
	assert.equal(ICONS["/favicon.ico"].type, "image/x-icon");
	assert.deepEqual([...ico.slice(0, 8)], [0, 0, 1, 0, 1, 0, 32, 32]);
	const d = new DataView(ico.buffer);
	assert.equal(d.getUint32(14, true), ico.length - 22, "the image's size");
	assert.equal(d.getUint32(18, true), 22, "and where it starts");
	assert.deepEqual([...ico.slice(22, 30)], png);
	assert.equal(ICONS["/favicon.svg"].type, "image/svg+xml");
	assert.match(ICONS["/favicon.svg"].body as string, /^<svg [^>]*viewBox="106 6 112 112"/);
	assert.ok(ICONS[FEED_ICON] !== undefined, "the feeds' icon is served");
});

test("Every page links the icon, and the feeds name it", () => {
	for (const path of ["/favicon.svg", "/favicon.ico",
	    "/apple-touch-icon.png"])
		assert.ok(ICON_LINKS.includes(`href="${path}"`), path);
	const page = readFileSync("src/page.ts", "utf8");
	assert.equal(page.split("<head>").length - 1,
	    page.split("${ICON_LINKS}\n<style>").length - 1, "every head");
	const f = revisionsFeed([]);
	assert.match(f, /<icon>https:\/\/rootchanges\.org\/apple-touch-icon\.png<\/icon>\n<logo>https:\/\/rootchanges\.org\/apple-touch-icon\.png<\/logo>/);
});
