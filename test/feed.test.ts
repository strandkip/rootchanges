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

/* The Atom feeds, and each revision's page. */

import assert from "node:assert/strict";
import { test } from "node:test";
import { entryHtml, REBUILT, rebuilt, revisionsFeed, shorten, SUMMARY_MAX,
    tldFeed, xml } from
    "../src/feed.ts";
import { recordsHeader, revisionPage, revisionText, type RevisionData } from "../src/page.ts";
import { type ChangeRow } from "../src/store.ts";
import { moved, movedResponse } from "../src/summary.ts";

const row: ChangeRow = {
	serial: 2026121901, previous: 2026121900,
	fetched_at: Date.UTC(2026, 11, 19, 12, 3, 4, 567),
	computed_at: 0, tlds: 1442, changed: 1, apex: 0, added: 40,
	removed: 39, rrsig_added: 30, rrsig_removed: 30, nsec_added: 2,
	nsec_removed: 2, events: null, headline: null, compliance: null, summary: "Root zone 2026121901 <&> \u0001 changed\n",
	error: null,
};

test("The feed has one entry per revision, escaped", () => {
	const f = revisionsFeed([row, { ...row, serial: 2026121900,
	    previous: null, fetched_at: 0 }]);
	assert.match(f, /^<\?xml version="1.0" encoding="utf-8"\?>\n<feed xmlns="http:\/\/www.w3.org\/2005\/Atom">/);
	/* IDs keep the first address, so no entry is shown again. */
	assert.match(f, /<id>https:\/\/rootchanges\.strandkip\.nl\/feed<\/id>/);
	assert.match(f, /<id>https:\/\/rootchanges\.strandkip\.nl\/2026121901<\/id>/);
	assert.match(f, /<link rel="self" type="application\/atom\+xml" href="https:\/\/rootchanges\.org\/feed"\/>/);
	/* Written again on 23 December 2026, and updated then, once. */
	assert.match(f, /<updated>2026-12-23T12:25:00Z<\/updated>\n<author>/);
	assert.equal((f.match(/<entry>/g) ?? []).length, 2);
	assert.match(f, /<title>Root zone 2026121901: 1 delegation changed<\/title>/);
	assert.match(f, /<title>Root zone 2026121900: the first in the archive<\/title>/);
	/* HTML, escaped once as HTML and once more as XML. */
	assert.match(f, /<content type="html">&lt;p&gt;Root zone 2026121901 &amp;lt;&amp;amp;&amp;gt; \uFFFD changed&lt;\/p&gt;\n<\/content>/);
	assert.ok(!/[\u0000-\u0008]/.test(f));
	assert.match(revisionsFeed([]), /<updated>1970-01-01T00:00:00Z<\/updated>/);
});

test("Entries from before the rebuild say they were updated then", () => {
	assert.equal(rebuilt(REBUILT - 1), REBUILT);
	assert.equal(rebuilt(0), REBUILT);
	assert.equal(rebuilt(REBUILT), REBUILT);
	assert.equal(rebuilt(REBUILT + 1), REBUILT + 1, "a later one, as fetched");
	const later = REBUILT + 60_000;
	const f = revisionsFeed([{ ...row, serial: 2026122400,
	    previous: 2026122303, fetched_at: later }, row]);
	assert.deepEqual([...f.matchAll(/<updated>([^<]+)<\/updated>/g)]
	    .map((m) => m[1]), ["2026-12-23T12:26:00Z", "2026-12-23T12:26:00Z",
	    "2026-12-23T12:25:00Z"], "the feed, the new entry, the old one");
	assert.match(tldFeed("example", [{ serial: 2026121901, text: "Added.",
	    fetched_at: row.fetched_at }]), /<updated>2026-12-23T12:25:00Z<\/updated>\n<content/);
});

test("A long summary is cut at a line, saying where the rest is", () => {
	const short = "Root zone 1:\n\n  com: x\n";
	assert.equal(shorten(short, "L"), short);
	const lines = Array.from({ length: 2000 }, (_, i) => `  tld${i}: changed`);
	const long = `Root zone 2026121900:\n\n${lines.join("\n")}\n`;
	const s = shorten(long, "https://x/2026121900");
	assert.ok(s.length < SUMMARY_MAX + 100, `${s.length}`);
	assert.ok(long.startsWith(s.slice(0, s.indexOf("\n  ... and"))));
	const kept = s.split("\n").filter((l) => /^  tld/.test(l)).length;
	assert.match(s, new RegExp(`\\n\\n  \\.\\.\\. and ` +
	    `${(2000 - kept).toLocaleString("en-GB")} more lines: ` +
	    "https://x/2026121900\\n$"));
	assert.ok(kept > 100);
	const f = revisionsFeed([{ ...row, summary: long }]);
	/*
	 * Cut as text, so its markup adds a fixed amount a line: an item's
	 * tags, escaped, are 22 characters, with a few to spare.
	 */
	const items = s.split("\n").filter((l) => l !== "").length;
	assert.ok(f.length < s.length + items * 30 + 2000, `${f.length}`);
	assert.match(f, /\.\.\. and [0-9,]+ more lines: &lt;a href=/);
	/* One line longer than the limit: cut at a space, not in a word. */
	const words = "word ".repeat(3000);
	const w = shorten(words, "L");
	assert.match(w, /^(word )*word\n  \.\.\. and 1 more line: L\n$/);
	assert.ok(w.length <= SUMMARY_MAX + 40);
	/* A TLD's feed is cut the same way. */
	const t = tldFeed("com", [{ serial: 2026121900, fetched_at: 0,
	    text: `com: ${"ns changed ".repeat(2000)}` }]);
	assert.match(t, /\.\.\. and 1 more line: &lt;a href=&quot;https:\/\/rootchanges\.org\/2026121900&quot;/);
	assert.ok(t.length < SUMMARY_MAX + 1000, `${t.length}`);
});

test("A summary is paragraphs, its delegations a list, its links links", () => {
	const s = "Root zone 2026122000 (fetched 20 Dec, ZONEMD and DNSSEC), " +
	    "changes since 2026121901:\n\nA new ZSK was published.\n" +
	    "example lost its DS.\n\nIn detail:\n\n  com: NS a.example " +
	    "added.\n  example: DS 1 8 2 removed.\n  ... and 3 more lines: " +
	    "https://rootchanges.org/2026122000\n\nIn all, 9 records were " +
	    "added; 1,442 TLDs. https://rootchanges.org/2026122000\n";
	assert.equal(entryHtml(s),
	    "<p>Root zone 2026122000 (fetched 20 Dec, ZONEMD and DNSSEC), " +
	    "changes since 2026121901:</p>\n" +
	    "<p>A new ZSK was published.</p>\n<p>example lost its DS.</p>\n" +
	    "<p>In detail:</p>\n<ul>\n<li>com: NS a.example added.</li>\n" +
	    "<li>example: DS 1 8 2 removed.</li>\n<li>... and 3 more lines: " +
	    "<a href=\"https://rootchanges.org/2026122000\">" +
	    "https://rootchanges.org/2026122000</a></li>\n</ul>\n" +
	    "<p>In all, 9 records were added; 1,442 TLDs. " +
	    "<a href=\"https://rootchanges.org/2026122000\">" +
	    "https://rootchanges.org/2026122000</a></p>\n");
	/* A link at the end of a sentence keeps its full stop outside. */
	assert.equal(entryHtml("See https://rootchanges.org/keys."),
	    "<p>See <a href=\"https://rootchanges.org/keys\">" +
	    "https://rootchanges.org/keys</a>.</p>\n");
	/* Only the site's own addresses become links. */
	assert.equal(entryHtml("https://example.com/x <b>"),
	    "<p>https://example.com/x &lt;b&gt;</p>\n");
});

test("A TLD's feed has its own lines", () => {
	const f = tldFeed("xn--p1ai", [{ serial: 2026121901,
	    text: "NS a.example removed.", fetched_at: 0 }]);
	assert.match(f, /<id>https:\/\/rootchanges\.strandkip\.nl\/tld\/xn--p1ai\/feed<\/id>/);
	assert.match(f, /<title>Root zone changes for xn--p1ai<\/title>/);
	assert.match(f, /<id>https:\/\/rootchanges\.strandkip\.nl\/2026121901#xn--p1ai<\/id>/);
	assert.match(f, /<content type="html">&lt;p&gt;xn--p1ai: NS a.example removed \(root zone 2026121901\).&lt;\/p&gt;\n<\/content>/);
	assert.equal(xml("\"'\t\n\u007f\u{1F426}\uFFFE\uD800"),
	    "&quot;'\t\n\u007f\u{1F426}\uFFFD\uFFFD");
});

const copy = { serial: 2026121901, kind: "axfr", source: "AXFR from " +
    "lax.xfr.dns.icann.org (192.0.32.132)", fetchedAt: 0, size: 1,
    verified: true, checks: 2, confidence: 5, agreeing: 1, content: null, detail: "",
    object: "zones/2026/2026121901.axfr.gz",
    quarantined: false, sha256: "ab".repeat(32) };
const data: RevisionData = { serial: 2026121901, copies: [copy],
    records: null, changes: row, lines: [{ tld: ".", text: "SOA refresh 1800 to 3600." },
    { tld: "example", text: "<b>DS</b> removed." }], said: [], older: 2026121900,
    newer: null };

test("A revision's page lists its changes, its neighbours and its files", () => {
	const p = revisionPage(data);
	assert.match(p, /<h1>Root zone 2026121901: 1 delegation changed<\/h1>/);
	assert.match(p, /<a href="\/2026121900">&larr; 2026121900<\/a>/);
	assert.ok(!/&rarr;/.test(p));
	assert.match(p, /<td>the root zone<\/td><td>SOA refresh 1800 to 3600.<\/td>/);
	assert.match(p, /&lt;b&gt;DS&lt;\/b&gt; removed/);
	assert.match(revisionPage({ ...data, said: [".example <is> signed."] }),
	    /<\/h2>\n+<ul>\n<li>\.example &lt;is&gt; signed\.<\/li>\n<\/ul>\n<table>/);
	assert.match(revisionPage({ ...data, changes: { ...row, apex: 1,
	    events: 1, headline: ".example signed" } }),
	    /<h1>Root zone 2026121901: \.example signed<\/h1>/);
	assert.match(p, /<a href="\/2026121901.diff">The full diff<\/a>/);
	assert.match(p, /<a href="\/zones\/2026\/2026121901.axfr.gz">AXFR<\/a>/);
	assert.match(p, /In all, 40 records were added and 39 removed; of those, 30 added and 30 removed were signatures \(RRSIG\), and 2 added and 2 removed were NSEC records\./);
	assert.ok(!/<script/i.test(p));
	const t = revisionText(data);
	assert.match(t, /^Root zone 2026121901 <&> \u0001 changed\n\nIn all,/);
	assert.match(t, /https:\/\/rootchanges.org\/2026121901.diff/);
});

test("A revision's page says when there is nothing to show yet", () => {
	const none = { ...data, changes: null, lines: [] };
	assert.match(revisionPage(none), /has not been worked out yet/);
	assert.match(revisionPage({ ...none, copies: [{ ...copy,
	    quarantined: true, detail: "ZONEMD <mismatch>" }] }),
	    /Every copy of this revision failed its checks[\s\S]*failed its checks<\/span>: ZONEMD &lt;mismatch&gt;/);
	const err = { ...data, lines: [], changes: { ...row, error: "line 7: bad" } };
	assert.match(revisionPage(err), /could not be worked out: line 7: bad/);
	assert.ok(!/full diff/.test(revisionPage(err)));
	const quiet = { ...data, lines: [] };
	assert.match(revisionPage(quiet), /Nothing but the serial and signatures changed since 2026121900/);
	const first = { ...data, lines: [], changes: { ...row, previous: null } };
	assert.match(revisionPage(first), /The first revision in the archive, with 1,442 TLDs/);
	assert.ok(!/full diff/.test(revisionPage(first)));
});

test("A revision's files say how each was checked and what it holds", () => {
	const c = "0123456789ab".repeat(5) + "cdef";
	const p = revisionPage({ ...data, copies: [copy,
	    { ...copy, checks: 1, confidence: 4, agreeing: 2, content: c },
	    { ...copy, checks: 0, confidence: 1, content: "" }] });
	assert.match(p, /<td>5 \(ZONEMD and DNSSEC\)<\/td>\n<td><code>not worked out yet<\/code><\/td>/);
	assert.match(p, /<td>4 \(DNSSEC, and 2 independent copies agree\)<\/td>\n<td><code>0123456789ab<\/code><\/td>/);
	assert.match(p, /<span class="dim">1 \(one copy, unchecked\)<\/span><\/td>\n<td><code>unreadable<\/code><\/td>/);
	assert.match(p, /<th>Confidence<\/th><th>Content<\/th>/);
	const t = revisionText({ ...data, copies: [{ ...copy, checks: 1,
	    confidence: 3, content: c }] });
	assert.match(t, /\(axfr, from AXFR from [^)]*\), confidence 3 \(DNSSEC\), content 0123456789ab\)/);
});

test("A copy from another source is named, not linked", () => {
	const held = { ...data, copies: [{ ...copy, object: null }] };
	const p = revisionPage(held);
	assert.ok(!/axfr\.gz/.test(p));
	assert.match(p, /<td>AXFR\n\(not offered as received; only our own fetches are\)<\/td>/);
	const t = revisionText(held);
	assert.ok(!/axfr\.gz/.test(t));
	assert.match(t, /^  not offered as received; only our own fetches are \(axfr, /m);
});

test("A revision's page offers the records served, or says why not", () => {
	const none = revisionPage(data);
	assert.match(none, /The records are not offered for download/);
	assert.ok(!/2026121901\.zone\.gz/.test(none));
	const some = { ...data, records: "cd".repeat(32) };
	assert.match(revisionPage(some),
	    /<a href="\/2026121901\.zone\.gz">The records<\/a>, gzipped: those held with most confidence.*content <code>cdcdcdcdcdcd<\/code>/s);
	assert.match(revisionText(some),
	    /The records, https:\/\/rootchanges\.org\/2026121901\.zone\.gz, gzipped/);
	assert.match(revisionPage(some),
	    /<a href="\/2026121901\.zone\.gz\.json">How they were made/);
	assert.match(revisionText(some), /confidence, https:\/\/rootchanges\.org\/2026121901\.zone\.gz\.json, as JSON/);
	assert.match(revisionText(data), /The records are not offered/);
});

test("The records served begin with what they are and who holds them", () => {
	const records = "cd".repeat(32);
	const held = { ...copy, content: records, confidence: 4, checks: 1,
	    agreeing: 2,
	    source: "AXFR from k.root-servers.net,\nin a collection" };
	const h = recordsHeader(2026121901, records, [held,
	    { ...copy, content: "ef".repeat(32) },
	    { ...copy, content: records, quarantined: true }]);
	assert.ok(h.split("\n").slice(0, -1).every((l) => l.startsWith("; ")), h);
	assert.match(h, /^; Root zone 2026121901: /);
	assert.match(h, /\n; https:\/\/rootchanges\.org\/2026121901\n/);
	assert.match(h, new RegExp(`\\n; Content digest, the SHA-256 of the lines after these: ${records}\\n`));
	assert.match(h, /\n; Confidence: 4 \(DNSSEC, and 2 independent copies agree\)\n/);
	assert.match(h, /\n; How it was made, from which copies, and why it has that confidence, as JSON: https:\/\/rootchanges\.org\/2026121901\.zone\.gz\.json\n/);
	/* Only the copies holding these records, and none quarantined. */
	assert.match(h, /; Held in this form by:\n;   AXFR from k\.root-servers\.net, in a collection, confidence 4 \(DNSSEC, and 2 independent copies agree\)\n$/);
});

test("The first address redirects to the same path at the new one", () => {
	assert.equal(moved(new URL("https://rootchanges.strandkip.nl/tld/com/" +
	    "feed?x=1")), "https://rootchanges.org/tld/com/feed?x=1");
	assert.equal(moved(new URL("https://rootchanges.strandkip.nl/")),
	    "https://rootchanges.org/");
	assert.equal(moved(new URL("https://rootchanges.org/feed")), null);
	assert.equal(moved(new URL("https://rootchanges.strandkip.workers.dev/")),
	    null);
});

test("The first address answers 301, with an empty body for HEAD", async () => {
	const old = new URL("https://rootchanges.strandkip.nl/2026122100.txt");
	const get = movedResponse(old, "GET", new Headers())!;
	assert.equal(get.status, 301);
	assert.equal(get.headers.get("location"),
	    "https://rootchanges.org/2026122100.txt");
	assert.equal(get.headers.get("cache-control"), "public, max-age=86400");
	assert.equal(await get.text(),
	    "Moved to https://rootchanges.org/2026122100.txt\n");
	const head = movedResponse(old, "HEAD", new Headers())!;
	assert.equal(head.status, 301);
	assert.equal(head.body, null);
	assert.equal(movedResponse(new URL("https://rootchanges.org/"), "GET",
	    new Headers()), null);
});
