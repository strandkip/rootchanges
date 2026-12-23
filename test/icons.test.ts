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
import { FEED_ICON, ICON_LINKS, iconResponse, ICONS } from "../src/icons.ts";
import { coverage } from "../src/coverage.ts";
import { coveragePage, historyPage, notesPage, type PageData,
    revisionPage, sourcesPage } from "../src/page.ts";
import { ART, render, served } from "../tools/icons.ts";

test("The icon's module is what art/ makes", () => {
	assert.equal(readFileSync("src/icons.data.ts", "utf8"), render(),
	    "run make icons, and commit both");
	assert.equal(ICON_DATA.svg, served(readFileSync(
	    "art/rootchanges-avatar.svg", "utf8")));
	/* Served without the drawers' comments, and still whole. */
	assert.doesNotMatch(ICON_DATA.svg, /<!--|-->/);
	assert.match(ICON_DATA.svg, /^<svg [^>]*>\n  <g id="seagull">/);
	assert.match(ICON_DATA.svg, /<\/svg>\n?$/);
	for (const [name, file] of Object.entries(ART)) {
		assert.equal(ICON_DATA.art[name], served(readFileSync(`art/${file}`,
		    "utf8")), name);
		assert.equal(ICONS[`/art/${name}.svg`].type, "image/svg+xml");
	}
	assert.equal(served("<svg>\n  <!-- a\n  b -->\n  <g/>\n</svg>\n"),
	    "<svg>\n  <g/>\n</svg>\n");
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

test("The icons are answered, to GET and to HEAD", async () => {
	const h = (type: string) => new Headers({ "content-type": type });
	for (const [path, icon] of Object.entries(ICONS)) {
		const get = iconResponse(path, false, h) as Response;
		assert.equal(get.status, 200, path);
		assert.equal(get.headers.get("content-type"), icon.type, path);
		assert.equal(get.headers.get("cache-control"), "max-age=86400");
		const body = new Uint8Array(await get.arrayBuffer());
		assert.deepEqual(body, typeof icon.body === "string" ?
		    new TextEncoder().encode(icon.body) : icon.body, path);
		const head = iconResponse(path, true, h) as Response;
		assert.equal(head.headers.get("content-type"), icon.type);
		assert.equal(await head.text(), "", `${path}, HEAD`);
	}
	assert.equal(iconResponse("/favicon.png", false, h), null);
	assert.equal(iconResponse("/", false, h), null);
});

test("Every page links the icon, and the feeds name it", () => {
	for (const path of ["/favicon.svg", "/favicon.ico",
	    "/apple-touch-icon.png"])
		assert.ok(ICON_LINKS.includes(`href="${path}"`), path);
	const page = readFileSync("src/page.ts", "utf8");
	assert.equal(page.split("<head>").length - 1,
	    page.split("${ICON_LINKS}\n<style>").length - 1, "every head");
	/* And as rendered, inside each kind of page's head. */
	const d: PageData = { revisions: [], count: 0, servers: [],
	    problems: [], changes: new Map(), coverage: coverage([], 0),
	    size: [], signing: [], keys: [], events: [], said: new Map(),
	    compliance: null, now: 0 };
	const pages = [historyPage(d), coveragePage(coverage([], 0)),
	    sourcesPage([]), notesPage([])];
	for (const p of pages) {
		const head = p.slice(p.indexOf("<head>"), p.indexOf("</head>"));
		assert.ok(head.includes(ICON_LINKS), p.slice(0, 200));
	}
	const f = revisionsFeed([]);
	assert.match(f, /<icon>https:\/\/rootchanges\.org\/apple-touch-icon\.png<\/icon>\n<logo>https:\/\/rootchanges\.org\/apple-touch-icon\.png<\/logo>/);
});
