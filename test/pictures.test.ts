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

/* The feeds' pictures (decision 0015): which, drawn as of when, once. */

import assert from "node:assert/strict";
import { test } from "node:test";
import { type Browser, CLAIM_MS, complianceChart, complianceWindow,
    drawPicture, pictureChart, pictureHtml, pictureKey, PICTURE_PATH,
    pictureResponse, PICTURES, picturesFor, render, ZSK_DAYS }
    from "../src/pictures.ts";
import { type ComplianceRows } from "../src/compliance.ts";
import { revisionsFeed, tldFeed } from "../src/feed.ts";
import { type ChangeRow, CloudStore } from "../src/store.ts";
import { database, MemoryBucket } from "./helpers.ts";

const zsk = (tag: number, signs = true) => ({ tag, ksk: false,
    revoked: false, algorithm: 8, bits: 1280, signsKeys: false,
    signsZone: signs });
const ksk = (tag: number, signs = true) => ({ tag, ksk: true,
    revoked: false, algorithm: 8, bits: 2048, signsKeys: signs,
    signsZone: false });
const keys = (serial: number, ...k: object[]) => ({ serial,
    keys: JSON.stringify(k) });

test("Each kind of event has its picture", () => {
	const none = { now: null, before: null };
	assert.deepEqual(picturesFor([{ kind: "tld-added" }], none), ["tlds"]);
	/* Every DS change gets all three DS charts. */
	const ds = ["ds", "algorithms", "digests"];
	assert.deepEqual(picturesFor([{ kind: "tld-removed" },
	    { kind: "ds" }], none), ["tlds", ...ds]);
	for (const kind of ["ds-algorithm", "signed", "unsigned"])
		assert.deepEqual(picturesFor([{ kind }], none), ds, kind);
	assert.deepEqual(picturesFor([{ kind: "signed" }, { kind: "ds" }],
	    none), ds, "once each");
	assert.deepEqual(picturesFor([{ kind: "compliance" }], none),
	    ["compliance"]);
	assert.deepEqual(picturesFor([{ kind: "ns" }, { kind: "glue" },
	    { kind: "soa" }, { kind: "zonemd" }], none), []);
	/* A key event's picture goes by which keys changed. */
	const key = [{ kind: "key-added" }];
	assert.deepEqual(picturesFor(key, { before: keys(2026122100, ksk(20326),
	    zsk(1)), now: keys(2026122200, ksk(20326), zsk(1), zsk(2, false)) }), ["zsk"]);
	assert.deepEqual(picturesFor(key, { before: keys(2026122100, ksk(20326),
	    zsk(1)), now: keys(2026122200, ksk(20326), ksk(38696, false), zsk(1)) }),
	    ["ksk"]);
	assert.deepEqual(picturesFor([{ kind: "key-revoked" }], { before:
	    keys(2026122100, ksk(20326), zsk(1)), now: keys(2026122200, ksk(20326, false),
	    zsk(1)) }), ["ksk"], "a key that stops signing changed");
	assert.deepEqual(picturesFor([{ kind: "key-removed" }], { before:
	    keys(2026122100, ksk(20326), zsk(1), zsk(2)), now: keys(2026122200, ksk(20326),
	    zsk(2)) }), ["zsk"]);
	assert.deepEqual(picturesFor(key, none), [], "keys not known");
	assert.deepEqual(picturesFor(key, { before: keys(2026122100), now: { serial: 2026122200,
	    keys: null } }), []);
});

/* A day's numbers, for every day from 2026-01-01 for n days. */
function rows(n: number) {
	const out = [];
	for (let i = 0; i < n; i++) {
		const d = new Date(Date.UTC(2026, 0, 1 + i)).toISOString()
		    .slice(0, 10).replace(/-/g, "");
		const q = Math.floor(i / 90);
		out.push({ serial: Number(`${d}00`), tlds: 1400 + i, cc: 300,
		    generic: 1098 + i, special: 1, test: 1, idn: 150,
		    signed: 1300, algorithms: '{"8":1300}', digests: '{"2":1300}',
		    keys: JSON.stringify([ksk(20326), zsk(100 + q)]) });
	}
	return out;
}

test("A picture shows the root zone as it stood at its revision", () => {
	const all = rows(356);	/* to 2026-12-22 */
	const tlds = pictureChart("tlds", 2026070100, all);
	assert.match(tlds, /aria-label="[^"]*2026-01-01 to 2026-07-01/);
	assert.doesNotMatch(tlds, /2026-12-22/, "nothing after it");
	assert.match(pictureChart("ds", 2026070100, all), /2026-01-01 to 2026-07-01/);
	for (const which of ["algorithms", "digests"] as const) {
		const c = pictureChart(which, 2026070100, all);
		assert.match(c, /2026-01-01 to 2026-07-01/, which);
		assert.doesNotMatch(c, /2026-12-22/, which);
	}
	assert.match(pictureChart("algorithms", 2026070100, all),
	    /RSASHA256/);
	assert.match(pictureChart("digests", 2026070100, all), /SHA-256/);
	assert.match(pictureChart("ksk", 2026070100, all),
	    /The root zone's KSKs, 2026-01-01 to 2026-07-01/);
	/* The ZSKs over six months only. */
	const z = pictureChart("zsk", 2026122200, all);
	assert.match(z, /The root zone's ZSKs, 2026-06-2[23] to 2026-12-22/);
	assert.ok(ZSK_DAYS >= 182 && ZSK_DAYS <= 184);
	assert.doesNotMatch(z, /ZSK 100\b/, "a ZSK gone over six months ago");
	assert.match(z, /ZSK 102/);
	assert.doesNotMatch(z, /KSK/);
	assert.equal(pictureChart("tlds", 2025010100, all), "", "none held yet");
	/* An eight-digit serial is earlier than any ten-digit one. */
	assert.equal(pictureChart("tlds", 19940810, all), "");
});

test("The ZSK picture spans its six months, however little is held", () => {
	/* A year-old revision, then the last five days. */
	const sparse = [rows(1)[0], ...rows(356).slice(-5)];
	const z = pictureChart("zsk", 2026122200, sparse);
	assert.match(z, /The root zone's ZSKs, 2026-06-2[23] to 2026-12-22;/);
	assert.match(z, /No DNSSEC held from 2026-06-2[23] to 2026-12-17/);
	assert.doesNotMatch(z, /class="brk"/);
});

test("The ZSK picture keeps keys in their real order", () => {
	/* ZSK 900 signs from January; ZSK 100 comes in in June. */
	const all = rows(356).map((r, i) => ({ ...r, keys: JSON.stringify(
	    [ksk(20326), ...(i < 150 ? [zsk(900)] : i < 200 ?
	    [zsk(900), zsk(100, false)] : [zsk(100)])]) }));
	const z = pictureChart("zsk", 2026122200, all);
	const y = (tag: number) => Number(new RegExp(
	    `<text[^>]*y="([\\d.]+)"[^>]*>ZSK ${tag}<`).exec(z)?.[1]);
	assert.ok(y(900) < y(100), "outgoing above incoming");
});

/* A compliance window's rows: one check failing on 2026-12-22. */
function verdicts(to = 2026122299): ComplianceRows {
	const days = [];
	for (const day of [20261120, 20261121, 20261221, 20261222, 20261223])
		days.push({ day, check: "ds-digest", n: 1, verdict:
		    day === 20261222 ? "inconsistent" : "consistent" });
	const keep = days.filter((d) => d.day * 100 <= to);
	return { days: keep, held: keep.map((d) => ({ day: d.day, n: 1 })),
	    newest: [], spans: [], progress: { checked: 4, held: 4,
	    first: null, last: null } };
}

test("The compliance picture is a month, to its revision", () => {
	const w = complianceWindow(2026122200);
	assert.equal(w.length, 31);
	assert.deepEqual([w[0], w[w.length - 1]], [20261122, 20261222]);
	assert.deepEqual(complianceWindow(19930311).slice(-2),
	    [19930310, 19930311]);
	assert.deepEqual(complianceWindow(7), [], "no date, no window");
	const c = complianceChart(2026122200, verdicts(2026122200));
	assert.match(c, /from 22 Nov 2026 to 22 Dec 2026/);
	assert.match(c, /22 Dec 2026, [^:]*: inconsistent/);
	assert.match(c, /21 Dec 2026, [^:]*: consistent/);
	assert.doesNotMatch(c, /2[03] Nov 2026|23 Dec 2026/);
	/* It fits the picture's width. */
	assert.ok(Number(/width="([0-9]+)"/.exec(c)?.[1]) <= 760);
	assert.equal(complianceChart(7, verdicts()), "");
});

test("A picture's page needs nothing from outside", () => {
	const h = pictureHtml("ksk", 2026122200, "<svg></svg>");
	assert.match(h, /<div id="picture">\n<p>The root zone's KSKs <span>to root zone 2026122200, rootchanges\.org<\/span><\/p>\n<svg><\/svg>/);
	assert.doesNotMatch(h, /src=|href=|@import|url\(/);
	assert.match(h, /color-scheme: light/);
});

const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1]);

/* A browser that answers with what it is given, and keeps the calls. */
function browser(answer: () => Response) {
	const calls: { action: string; options: any }[] = [];
	const b: Browser = { quickAction: async (action, options) => {
		calls.push({ action, options });
		return answer();
	} };
	return { b, calls };
}

test("Browser Run photographs the picture alone", async () => {
	const { b, calls } = browser(() => new Response(PNG));
	assert.deepEqual(new Uint8Array(await render(b, "<p>x</p>")), PNG);
	assert.equal(calls[0].action, "screenshot");
	assert.equal(calls[0].options.html, "<p>x</p>");
	assert.equal(calls[0].options.selector, "#picture");
	assert.equal(calls[0].options.viewport.deviceScaleFactor, 2);
	await assert.rejects(render(browser(() => new Response("busy",
	    { status: 429 })).b, ""), /answered 429/);
	await assert.rejects(render(browser(() => new Response("<!DOCTYPE html>")).b, ""),
	    /not a PNG/);
});

const change = (serial: number, previous: number | null): ChangeRow => ({
	serial, previous, fetched_at: Date.UTC(2026, 11, 22), computed_at: 0,
	tlds: 1442, changed: 1, apex: 1, added: 1, removed: 0, rrsig_added: 0,
	rrsig_removed: 0, nsec_added: 0, nsec_removed: 0, events: 1,
	headline: "a new ZSK", compliance: null, summary: "Root zone\n",
	error: null });

/* A store with one of /feed's revisions, a new ZSK in it. */
function store(days = 356, kind = "key-added", checked = true) {
	const kept = new Map<string, ArrayBuffer>();
	const problems: string[] = [];
	const claims = new Map<string, number>();
	const all = rows(days);
	const s = {
		kept, problems, claims, stats: 0,
		claimPicture: async (key: string, now: number, hold: number) => {
			const c = claims.get(key);
			if (c !== undefined && now - c < hold)
				return false;
			claims.set(key, now);
			return true;
		},
		releasePicture: async (key: string) => {
			claims.delete(key);
		},
		object: async (key: string) => kept.has(key) ? { body:
		    new Response(kept.get(key)).body as ReadableStream } : null,
		feedChange: async (serial: number) => serial === 2026122200 ?
		    change(2026122200, 2026122100) : null,
		eventsOf: async () => new Map([[2026122200, [{ kind,
		    tld: ".", text: "Something." }]]]),
		keysOf: async () => new Map([[2026122100, keys(2026122100,
		    ksk(20326), zsk(103))], [2026122200, keys(2026122200,
		    ksk(20326), zsk(103), zsk(104, false))]]),
		statRows: async () => {
			s.stats++;
			return all;
		},
		bounds: [] as (number | undefined)[][],
		complianceRows: async (from: number, to?: number) => {
			s.bounds.push([from, to]);
			return verdicts(to);
		},
		complianceOf: async (serial: number) => checked &&
		    serial === 2026122200 ? [{ check: "ds-digest" }] : [],
		putPicture: async (key: string, png: ArrayBuffer) => {
			kept.set(key, png);
		},
		problem: async (_at: number, text: string) => {
			problems.push(text);
		},
	};
	return s;
}

test("A picture is drawn once, and only one /feed carries", async () => {
	const s = store();
	const { b, calls } = browser(() => new Response(PNG));
	const got = await drawPicture(s, b, 2026122200, "zsk", 0);
	assert.ok("png" in got);
	assert.equal(calls.length, 1);
	assert.match(calls[0].options.html, /The root zone's ZSKs over six months/);
	assert.ok(s.kept.has(pictureKey(2026122200, "zsk")));
	assert.equal(pictureKey(2026122200, "zsk"),
	    "derived/pictures/2026122200/zsk.png");
	const again = await drawPicture(s, b, 2026122200, "zsk", 0);
	assert.ok("png" in again);
	assert.deepEqual(new Uint8Array(await new Response(again.png)
	    .arrayBuffer()), PNG);
	assert.equal(calls.length, 1, "kept, not drawn again");
	/* What no revision of /feed would carry is never drawn. */
	for (const [serial, which] of [[2026122200, "ksk"], [2026122200, "tlds"],
	    [2026122100, "zsk"]] as const)
		assert.deepEqual(await drawPicture(s, b, serial, which, 0),
		    { status: 404, text: "Not found\n" }, `${serial} ${which}`);
	assert.equal(calls.length, 1);
	assert.equal(s.stats, 1, "no work for what is refused");
	/* No browser, or one that fails: nothing kept, and a problem noted. */
	const t = store();
	assert.equal((await drawPicture(t, undefined, 2026122200, "zsk", 0) as
	    any).status, 503);
	const failing = browser(() => new Response("no", { status: 500 }));
	assert.equal((await drawPicture(t, failing.b, 2026122200, "zsk", 5) as
	    any).status, 503);
	assert.equal(t.kept.size, 0);
	assert.equal(t.claims.size, 0, "a failed drawing gives up its claim");
	assert.deepEqual(t.problems, ["Drawing the zsk picture for 2026122200: " +
	    "Browser Run answered 500"]);
	/* While one drawing is claimed, no other starts; a stale claim
	   gives way. */
	const u = store();
	const slow = browser(() => new Response(PNG));
	u.claims.set(pictureKey(2026122200, "zsk"), 1000);
	assert.deepEqual(await drawPicture(u, slow.b, 2026122200, "zsk",
	    1000 + CLAIM_MS - 1), { status: 503,
	    text: "Being drawn: try again shortly\n" });
	assert.equal(slow.calls.length, 0);
	assert.ok("png" in await drawPicture(u, slow.b, 2026122200, "zsk",
	    1000 + CLAIM_MS));
	assert.equal(slow.calls.length, 1);
	assert.equal(u.claims.size, 0, "nor is it kept once drawn");
	/* Not before its own numbers are worked out: the caption names it. */
	const v = store(355);	/* to 2026-12-21 */
	assert.deepEqual(await drawPicture(v, slow.b, 2026122200, "zsk", 0),
	    { status: 503, text: "Not worked out yet: try again later\n" });
	assert.equal(slow.calls.length, 1);
});

test("The compliance picture is drawn from the rows to its revision",
    async () => {
	const s = store(356, "compliance");
	const { b, calls } = browser(() => new Response(PNG));
	assert.ok("png" in await drawPicture(s, b, 2026122200, "compliance", 0));
	assert.deepEqual(s.bounds, [[20261122, 2026122200]]);
	assert.equal(s.stats, 0, "no stats needed");
	assert.match(calls[0].options.html,
	    /Each check's verdicts over a month <span>to root zone 2026122200/);
	assert.match(calls[0].options.html, /22 Dec 2026, [^:]*: inconsistent/);
	assert.match(calls[0].options.html, /svg\.verdicts \.fail/);
	assert.match(calls[0].options.html, /--bad:/);
	assert.ok(s.kept.has("derived/pictures/2026122200/compliance.png"));
	/* A revision with no compliance event has none. */
	assert.equal((await drawPicture(store(), b, 2026122200, "compliance",
	    0) as any).status, 404);
	/* Nor is it drawn before the revision's checks are done. */
	const u = store(356, "compliance", false);
	assert.deepEqual(await drawPicture(u, b, 2026122200, "compliance", 0),
	    { status: 503, text: "Not worked out yet: try again later\n" });
	assert.equal(calls.length, 1);
});

test("A DS picture is drawn for a DS change", async () => {
	const { b, calls } = browser(() => new Response(PNG));
	for (const which of ["ds", "algorithms", "digests"] as const)
		assert.ok("png" in await drawPicture(store(356, "signed"), b,
		    2026122200, which, 0), which);
	assert.match(calls[1].options.html, /TLDs with a DS, by algorithm/);
	assert.match(calls[2].options.html, /TLDs with a DS, by digest type/);
});

test("A picture's answer, to GET and to HEAD", async () => {
	const h = (type: string) => new Headers({ "content-type": type });
	const png = pictureResponse({ png: PNG.buffer }, false, h);
	assert.equal(png.status, 200);
	assert.equal(png.headers.get("content-type"), "image/png");
	assert.equal(png.headers.get("cache-control"),
	    "max-age=31536000, immutable");
	assert.deepEqual(new Uint8Array(await png.arrayBuffer()), PNG);
	const head = pictureResponse({ png: PNG.buffer }, true, h);
	assert.equal(head.status, 200);
	assert.equal(await head.text(), "");
	for (const isHead of [false, true]) {
		const r = pictureResponse({ status: 404, text: "Not found\n" },
		    isHead, h);
		assert.equal(r.status, 404, "a HEAD answers as its GET");
		assert.equal(r.headers.get("content-type"),
		    "text/plain; charset=utf-8");
		assert.equal(r.headers.get("cache-control"), null);
		assert.equal(await r.text(), isHead ? "" : "Not found\n");
	}
});

test("A picture's address names its revision and picture", () => {
	assert.deepEqual([...PICTURE_PATH.exec("/2026122200/zsk.png") ?? []],
	    ["/2026122200/zsk.png", "2026122200", "zsk"]);
	assert.ok(PICTURE_PATH.test("/19930311/tlds.png"));
	for (const p of PICTURES)
		assert.ok(PICTURE_PATH.test(`/2026122200/${p}.png`), p);
	for (const p of ["/2026122200/keys.png", "/02026122200/ds.png",
	    "/2026122200/ds.svg", "/2026122200/ds.png/", "/x/ds.png",
	    "/12345678901/ds.png"])
		assert.equal(PICTURE_PATH.test(p), false, p);
});

test("Feed entries show their pictures, first", () => {
	const r = change(2026122200, 2026122100);
	const f = revisionsFeed([r], () => [], (s) => s === 2026122200 ?
	    ["zsk", "ds"] : []);
	assert.match(f, /<content type="html">&lt;p&gt;&lt;img src=&quot;https:\/\/rootchanges\.org\/2026122200\/zsk\.png&quot; alt=&quot;The root zone's ZSKs over six months, to root zone 2026122200&quot; width=&quot;760&quot;&gt;&lt;\/p&gt;\n&lt;p&gt;&lt;img src=&quot;https:\/\/rootchanges\.org\/2026122200\/ds\.png&quot;[^\n]*\n&lt;p&gt;Root zone&lt;\/p&gt;\n<\/content>/);
	assert.doesNotMatch(revisionsFeed([r]), /img/);
	const t = tldFeed("example", [{ serial: 2026122200, text: "Added.",
	    fetched_at: 0 }], () => [], () => ["tlds"]);
	assert.match(t, /2026122200\/tlds\.png/);
});

test("The store finds /feed's revisions and their keys", async (t) => {
	let d;
	try {
		d = await database();
	} catch {
		t.skip("node:sqlite needs Node.js 22.13 or later");
		return;
	}
	const s = new CloudStore(d.d1, new MemoryBucket() as any);
	d.db.prepare("INSERT INTO stats (serial, tlds, cc, generic, special, " +
	    "test, idn, signed, algorithms, digests, keys) VALUES (?, 1, 0, 1, " +
	    "0, 0, 0, 0, '{}', '{}', ?)").run(2026122200, "[]");
	assert.deepEqual([...(await s.keysOf([2026122200, 1]))].map(([k, v]) =>
	    [k, { ...v }]), [[2026122200, { serial: 2026122200, keys: "[]" }]]);
	assert.equal(await s.feedChange(2026122200), null, "not one of ours");
	await s.putPicture("derived/pictures/1/ds.png", PNG.buffer);
	assert.ok(await s.object("derived/pictures/1/ds.png") !== null);
	const b = new MemoryBucket();
	const c = new CloudStore(d.d1, b as any);
	const k = "derived/pictures/1/tlds.png";
	assert.equal(await c.claimPicture(k, 1000, 60), true);
	assert.ok(b.objects.has("derived/drawing/1/tlds.png"),
	    "claims are kept apart from the pictures");
	assert.equal(await c.claimPicture(k, 1059, 60), false, "held");
	assert.equal(await c.claimPicture(k, 1060, 60), true, "stale");
	assert.equal(await c.claimPicture(k, 1100, 60), false);
	await c.releasePicture(k);
	assert.equal(b.objects.size, 0);
	assert.equal(await c.claimPicture(k, 1101, 60), true, "given up");
	/* Two taking over a stale claim at once: the second finds it
	   changed under it, and loses. */
	const get = b.get.bind(b);
	b.get = async (key: string) => {
		const o = await get(key);
		await b.put(key, "1200");	/* the other wins meanwhile */
		return o;
	};
	assert.equal(await c.claimPicture(k, 2000, 60), false);
});
