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

/* Notes (decision 0015): their files, what they match, and where shown. */

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { notesFor, NoteError, parseNote, unmatchedOf, noteHtml } from
    "../src/notes.ts";
import { NOTES } from "../src/notes.data.ts";
import { readNotes, render } from "../tools/notes.ts";
import { revisionsFeed, tldFeed } from "../src/feed.ts";
import { eventsPage, eventsText, notesPage, notesText, revisionPage,
    revisionText, type PageData } from "../src/page.ts";
import { type ChangeRow } from "../src/store.ts";
import { coverage } from "../src/coverage.ts";

const NOTE = `---
title: A <new> TLD
author: A. N. Author
written: 2026-12-23
about: event 2026122200 tld-added example
about: tld example from 2026-12-01 to 2026-12-31
link: https://www.iana.org/domains/root/db/example.html IANA's record & more
---
The first paragraph,
across two lines, citing [RFC 8976](https://www.rfc-editor.org/rfc/rfc8976).

A second, with https://rootchanges.org/2026122200. And <b>this</b>.
`;

test("A note's file is read", () => {
	const n = parseNote("notes/new-tld.md", NOTE);
	assert.equal(n.id, "new-tld");
	assert.equal(n.title, "A <new> TLD");
	assert.equal(n.written, "2026-12-23");
	assert.equal(n.revised, null);
	assert.deepEqual(n.about, [
		{ kind: "event", serial: 2026122200, event: "tld-added",
		    tld: "example" },
		{ kind: "tld", tld: "example", from: "2026-12-01",
		    to: "2026-12-31" },
	]);
	assert.deepEqual(n.links, [{ url: "https://www.iana.org/domains/root/" +
	    "db/example.html", title: "IANA's record & more" }]);
	assert.deepEqual(n.body, ["The first paragraph, across two lines, " +
	    "citing [RFC 8976](https://www.rfc-editor.org/rfc/rfc8976).",
	    "A second, with https://rootchanges.org/2026122200. And " +
	    "<b>this</b>."]);
	const more = parseNote("notes/x.md", NOTE.replace("written: 2026-12-23",
	    "written: 2026-12-23\nrevised: 2026-12-24\nabout: on 2026-12-22\n" +
	    "about: from 1993-03-11 to 1994-08-10\nabout: event 19930311 soa ."));
	assert.equal(more.revised, "2026-12-24");
	assert.deepEqual(more.about.slice(0, 3), [
		{ kind: "span", from: "2026-12-22", to: "2026-12-22" },
		{ kind: "span", from: "1993-03-11", to: "1994-08-10" },
		{ kind: "event", serial: 19930311, event: "soa", tld: "." },
	]);
});

test("A note that is not right is refused, saying where", () => {
	const bad = (file: string, text: string, why: RegExp) =>
	    assert.throws(() => parseNote(file, text), (e: Error) =>
	    e instanceof NoteError && why.test(e.message), why.source);
	const with_ = (from: string, to: string) => NOTE.replace(from, to);
	bad("notes/New.md", NOTE, /^notes\/New\.md: a note's name/);
	bad("notes/a.md", with_("---\ntitle", "title"), /a note begins with ---/);
	bad("notes/a.md", with_("\n---\nThe", "\nThe"), /no closing ---/);
	bad("notes/a.md", with_("author:", "by:"), /^notes\/a\.md:3: by is not one of/);
	bad("notes/a.md", with_("author: A. N. Author\n", ""), /no author/);
	bad("notes/a.md", with_("title: A <new> TLD", "title: A\ntitle: B"),
	    /title given twice/);
	bad("notes/a.md", with_("2026-12-23", "2026-02-30"), /2026-02-30 is not a date/);
	bad("notes/a.md", with_("2026-12-23", "2026-12-23\nrevised: 2026-12-22"),
	    /revised before it was written/);
	bad("notes/a.md", with_("tld-added", "tld-appeared"),
	    /tld-appeared is not a kind of event/);
	bad("notes/a.md", with_("2026122200", "20261222001"), /is not a serial/);
	bad("notes/a.md", with_("2026122200", "123"), /123 is not a serial/);
	bad("notes/a.md", with_("tld-added example", "tld-added Example"),
	    /Example is not a TLD/);
	bad("notes/a.md", with_("from 2026-12-01 to 2026-12-31",
	    "from 2026-12-31 to 2026-12-01"), /2026-12-01 is before 2026-12-31/);
	bad("notes/a.md", with_("about: tld example from", "about: in example from"),
	    /about what\?/);
	bad("notes/a.md", with_("link: https://www", "link: http://www"),
	    /a link is an https URL/);
	bad("notes/a.md", with_(" IANA's record & more", ""), /a link is an https URL/);
	bad("notes/a.md", NOTE.split("\n").filter((l) => !l.startsWith("about"))
	    .join("\n"), /about nothing/);
	bad("notes/a.md", NOTE.slice(0, NOTE.indexOf("The first")), /no words/);
});

test("A note is matched by what it is about", () => {
	const n = parseNote("notes/a.md", NOTE);
	const added = [{ kind: "tld-added", tld: "example" }];
	assert.deepEqual(notesFor([n], 2026122200, added, false), [n]);
	assert.deepEqual(notesFor([n], 2026122200, [{ kind: "ns",
	    tld: "other" }], false), [], "another event");
	assert.deepEqual(notesFor([n], 2026122200, [{ kind: "tld-added",
	    tld: "other" }], false), [], "the same kind at another TLD");
	assert.deepEqual(notesFor([n], 2026122201, added, false), [n],
	    "another revision, by the TLD alone");
	const one = parseNote("notes/d.md", NOTE.replace(/about: tld.*\n/, ""));
	assert.deepEqual(notesFor([one], 2026122201, added, false), [],
	    "an event's note, at another revision");
	/* By its TLD, within the dates given. */
	const ns = [{ kind: "ns", tld: "example" }];
	assert.deepEqual(notesFor([n], 2026123101, ns, false), [n]);
	assert.deepEqual(notesFor([n], 2027010100, ns, false), []);
	assert.deepEqual(notesFor([n], 2026113001, ns, false), []);
	assert.deepEqual(notesFor([n], 2027010100, ns, true), [],
	    "not outside its dates where spans are shown either");
	const tld = parseNote("notes/b.md", NOTE.replace(/about: .*\n/g, "")
	    .replace("link:", "about: tld example\nlink:"));
	assert.deepEqual(notesFor([tld], 1999053100, ns, false), [tld],
	    "with no dates, any time");
	const on = parseNote("notes/c.md", NOTE.replace(/about: .*\n/g, "")
	    .replace("link:", "about: on 2026-12-22\nlink:"));
	assert.deepEqual(notesFor([on], 2026122201, [], true), [on]);
	assert.deepEqual(notesFor([on], 2026122201, [], false), [],
	    "not where only events' notes are shown");
	assert.deepEqual(notesFor([on], 2026122300, [], true), []);
	assert.deepEqual(notesFor([on], 19940810, [], true), [],
	    "an eight-digit serial is dated too");
	/* What names an event nothing held matches. */
	assert.deepEqual(unmatchedOf(n, new Map([[2026122200, added]])), []);
	assert.deepEqual(unmatchedOf(n, new Map([[2026122200, ns]])),
	    [n.about[0]]);
	assert.deepEqual(unmatchedOf(n, new Map()), [n.about[0]]);
	assert.deepEqual(unmatchedOf(n, new Map([[2026122200, [{
	    kind: "tld-added", tld: "other" }]]])), [n.about[0]]);
});

test("A note's words are escaped, with only https links made", () => {
	const h = noteHtml(parseNote("notes/a.md", NOTE.replace("And <b>this",
	    "Not javascript:alert(1) nor [x](http://a.example). And <b>this")),
	    3, "https://rootchanges.org");
	assert.match(h, /^<section class="note">\n<h3 id="a">A &lt;new&gt; TLD<\/h3>\n/);
	assert.match(h, /citing <a href="https:\/\/www\.rfc-editor\.org\/rfc\/rfc8976">RFC 8976<\/a>\.<\/p>/);
	assert.match(h, /with <a href="https:\/\/rootchanges\.org\/2026122200">https:\/\/rootchanges\.org\/2026122200<\/a>\. Not/,
	    "a full stop after an address is not part of it");
	assert.match(h, /Not javascript:alert\(1\) nor \[x\]\(http:\/\/a\.example\)\. And &lt;b&gt;this&lt;\/b&gt;\.<\/p>/);
	assert.match(h, /<li><a href="https:\/\/www\.iana\.org\/domains\/root\/db\/example\.html">IANA's record &amp; more<\/a><\/li>/);
	assert.match(h, /<p class="dim">A\. N\. Author, 2026-12-23\. About tld-added at \.example in root zone 2026122200; \.example from 2026-12-01 to 2026-12-31\. <a href="https:\/\/github\.com\/strandkip\/rootchanges\/commits\/main\/notes\/a\.md">Its history<\/a>, and <a href="https:\/\/rootchanges\.org\/notes#a">all notes<\/a>\.<\/p>\n<\/section>$/);
	assert.doesNotMatch(h, /<b>/);
});

test("The notes built into the Worker are those in notes/", () => {
	assert.equal(readFileSync("src/notes.data.ts", "utf8"),
	    render(readNotes("notes")), "run make notes, and commit both");
	assert.deepEqual(NOTES, readNotes("notes"));
});

const row: ChangeRow = {
	serial: 2026122200, previous: 2026122101, fetched_at: Date.UTC(2026,
	    11, 22, 1), computed_at: 0, tlds: 1442, changed: 1, apex: 0,
	added: 1, removed: 0, rrsig_added: 0, rrsig_removed: 0, nsec_added: 0,
	nsec_removed: 0, events: 1, headline: "a new TLD, .example",
	compliance: null, summary: "Root zone 2026122200\n", error: null,
};

test("Notes are shown with what they are about", () => {
	const n = parseNote("notes/new-tld.md", NOTE.replace("written: 2026-12-23",
	    "written: 2026-12-23\nrevised: 2027-01-02"));
	const rev = { serial: 2026122200, copies: [], records: null,
	    changes: row, lines: [], said: ["A new TLD."], older: null,
	    newer: null, notes: [n] };
	assert.match(revisionPage(rev), /<li>A new TLD\.<\/li>\n<\/ul>\n<section class="note">\n<h3 id="new-tld">A &lt;new&gt; TLD<\/h3>/);
	assert.match(revisionText(rev), /\n\nNotes:\n\n> A <new> TLD\n>\n> The first paragraph, across two lines, citing \[RFC 8976\]\(https:\/\/www\.rfc-editor\.org\/rfc\/rfc8976\)\.\n>\n/);
	assert.match(revisionText(rev), /\n> - IANA's record & more: https:\/\/www\.iana\.org\/domains\/root\/db\/example\.html\n/);
	assert.match(revisionText(rev), /\n> A\. N\. Author, 2026-12-23, revised 2027-01-02\. About .*\. Its history: https:\/\/github\.com\/strandkip\/rootchanges\/commits\/main\/notes\/new-tld\.md, and all notes: https:\/\/rootchanges\.org\/notes\.txt\n/);
	assert.doesNotMatch(revisionText({ ...rev, notes: [] }), /Notes:/);
	const d: PageData = { revisions: [], count: 0, servers: [], problems: [],
	    changes: new Map(), coverage: coverage([], 0), size: [], signing: [],
	    keys: [], events: [row], said: new Map([[2026122200, ["A new TLD."]]]),
	    notes: new Map([[2026122200, [n]]]), compliance: null, now: 0 };
	assert.match(eventsPage(d), /<li>A new TLD\.<\/li>\n<\/ul>\n\n<section class="note">\n<h3 id="new-tld">/);
	assert.match(eventsPage(d), /<a href="\/notes#new-tld">all notes<\/a>/);
	assert.match(eventsText(d), /\n  - A new TLD\.\n  > A <new> TLD\n  >\n  > The first/);
	/* In the feeds, the entry moves when its note does. */
	const f = revisionsFeed([row], (s) => s === 2026122200 ? [n] : []);
	assert.match(f, /<updated>2027-01-02T00:00:00Z<\/updated>\n<content type="html">&lt;p&gt;Root zone 2026122200&lt;\/p&gt;\n&lt;section class=&quot;note&quot;&gt;\n&lt;h3 id=&quot;new-tld&quot;&gt;A &amp;lt;new&amp;gt; TLD/);
	assert.match(f, /^<updated>2027-01-02T00:00:00Z<\/updated>$/m);
	assert.match(f, /href=&quot;https:\/\/rootchanges\.org\/notes#new-tld&quot;/);
	assert.match(revisionsFeed([row]), /<updated>2026-12-23T12:25:00Z<\/updated>\n<content type="html">&lt;p&gt;Root zone 2026122200&lt;\/p&gt;\n<\/content>/);
	const t = tldFeed("example", [{ serial: 2026122200, text: "Added.",
	    fetched_at: row.fetched_at }], () => [n]);
	assert.match(t, /<updated>2027-01-02T00:00:00Z<\/updated>/);
	assert.match(t, /A &amp;lt;new&amp;gt; TLD/);
});

test("Every note is listed, with what nothing held matches yet", () => {
	const n = parseNote("notes/new-tld.md", NOTE);
	const old = parseNote("notes/old.md", NOTE.replace(/about: .*\n/g, "")
	    .replace("link:", "about: from 1999-05-31 to 2000-01-01\nlink:"));
	const list = [{ note: old, unmatched: [] }, { note: n,
	    unmatched: [n.about[0]] }];
	const p = notesPage(list);
	assert.ok(p.indexOf('id="new-tld"') < p.indexOf('id="old"'),
	    "newest first by what they are about");
	const both = parseNote("notes/both.md", NOTE.replace("link:",
	    "about: on 1999-06-01\nlink:"));
	const q = notesPage([{ note: both, unmatched: [] }, { note: old,
	    unmatched: [] }]);
	assert.ok(q.indexOf('id="both"') < q.indexOf('id="old"'),
	    "by the earliest thing each is about");

	assert.match(p, /<h2 id="new-tld">/);
	assert.match(p, /<\/section>\n<p class="bad">Matches nothing held yet: tld-added at \.example in root zone 2026122200\.<\/p>/);
	assert.match(p, /<link rel="alternate" type="text\/plain" href="\/notes\.txt">/);
	assert.equal(p.match(/class="bad"/g)?.length, 1);
	const t = notesText(list);
	assert.match(t, /^# Notes\n/);
	assert.match(t, /\n## A <new> TLD\n\nThe first/);
	assert.match(t, /\nMatches nothing held yet: tld-added at \.example in root zone 2026122200\.\n/);
	assert.match(notesPage([]), /<p>None yet\.<\/p>/);
	assert.match(notesText([]), /\nNone yet\.\n/);
});
