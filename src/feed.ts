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
 * Atom feeds (RFC 4287): every revision with its summary at /feed, and
 * each TLD's own changes at /tld/NAME/feed.
 */

import { FEED_ICON } from "./icons.ts";
import { type ChangeRow, headlineOf } from "./store.ts";
import { type Note, noteDay, noteHtml } from "./notes.ts";
import { CAPTIONS, type Picture } from "./pictures.ts";
import { FEED_IDS, lineText, SITE, title, where } from "./summary.ts";

export const FEED_ENTRIES = 50;

/*
 * The most of a summary an entry carries, in characters; the rest is on
 * the revision's page. A revision worked out against one long before it
 * can change every delegation, and a summary of hundreds of kilobytes.
 */
export const SUMMARY_MAX = 8000;

/*
 * A summary cut to SUMMARY_MAX at a line break, saying where the rest
 * is. Only a first line longer than that is cut within it, at a space
 * where there is one.
 */
export function shorten(summary: string, link: string): string {
	if (summary.length <= SUMMARY_MAX)
		return summary;
	const line = summary.lastIndexOf("\n", SUMMARY_MAX);
	const space = summary.lastIndexOf(" ", SUMMARY_MAX);
	const kept = summary.slice(0, line >= 0 ? line + 1 :
	    space > 0 ? space : SUMMARY_MAX);
	const left = summary.slice(kept.length).split("\n")
	    .filter((l) => l !== "").length;
	return `${kept}\n  ... and ${left.toLocaleString("en-GB")} more ` +
	    `line${left === 1 ? "" : "s"}: ${link}\n`;
}

/* HTML text, escaped, with the site's own addresses as links. */
function html(s: string): string {
	const e = s.replace(/&/g, "&amp;").replace(/</g, "&lt;")
	    .replace(/>/g, "&gt;").replace(/"/g, "&quot;");
	return e.replace(/https:\/\/rootchanges\.org(?:\/[A-Za-z0-9._\/#-]*)?/g,
	    (u) => {
		const end = u.endsWith(".") ? "." : "";
		const href = end ? u.slice(0, -1) : u;
		return `<a href="${href}">${href}</a>${end}`;
	});
}

/*
 * A summary as HTML, so that readers keep its shape (Joe, 23 December
 * 2026): text that runs on across a blank line is one block, a block
 * whose lines are indented is a list, one item a line, and in any other
 * block each line is a paragraph of its own.
 */
export function entryHtml(text: string): string {
	return text.split(/\n[ \t]*\n/).map((b) => b.split("\n")
	    .filter((l) => l.trim() !== "")).filter((ls) => ls.length > 0)
	    .map((ls) => ls.every((l) => /^\s/.test(l)) ?
	    `<ul>\n${ls.map((l) => `<li>${html(l.trim())}</li>\n`).join("")}</ul>\n` :
	    ls.map((l) => `<p>${html(l.trim())}</p>\n`).join("")).join("");
}

/* XML 1.0 text: escaped, and without the characters it forbids. */
export function xml(s: string): string {
	return s.replace(/[^\t\n\r\x20-\uD7FF\uE000-\uFFFD\u{10000}-\u{10FFFF}]/gu,
	    "\uFFFD")
	    .replace(/&/g, "&amp;").replace(/</g, "&lt;")
	    .replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

const stamp = (ms: number) => new Date(ms).toISOString()
    .replace(/\.\d{3}Z$/, "Z");

interface Entry {
	id: string;
	title: string;
	link: string;
	updated: number;
	content: string;
	notes: Note[];
	/* Its pictures, at link/NAME.png (decision 0015). */
	pictures: Picture[];
	serial: number;
}

/*
 * When every entry before it was written again, once, with today's
 * summaries and pictures first (Joe, 23 December 2026): such an entry
 * says it was updated then, so that readers fetch it again.
 */
export const REBUILT = Date.UTC(2026, 11, 23, 12, 25);

/* An entry's updated time, from its revision's fetched time. */
export function rebuilt(fetched: number): number {
	return fetched < REBUILT ? REBUILT : fetched;
}

/* An entry's pictures, in its HTML. */
function picturesHtml(e: Entry): string {
	return e.pictures.map((p) => `<p><img src="${e.link}/${p}.png" ` +
	    `alt="${CAPTIONS[p]}, to root zone ${e.serial}" width="760"></p>\n`)
	    .join("");
}

function atom(id: string, name: string, self: string, alternate: string,
    entries: Entry[]): string {
	const updated = Math.max(0, ...entries.flatMap((e) => [e.updated,
	    ...e.notes.map(noteDay)]));
	return `<?xml version="1.0" encoding="utf-8"?>
<feed xmlns="http://www.w3.org/2005/Atom">
<id>${xml(id)}</id>
<title>${xml(name)}</title>
<updated>${stamp(updated)}</updated>
<author><name>rootchanges</name></author>
<icon>${SITE}${FEED_ICON}</icon>
<logo>${SITE}${FEED_ICON}</logo>
<link rel="self" type="application/atom+xml" href="${xml(self)}"/>
<link rel="alternate" type="text/html" href="${xml(alternate)}"/>
${entries.map((e) => `<entry>
<id>${xml(e.id)}</id>
<title>${xml(e.title)}</title>
<link rel="alternate" type="text/html" href="${xml(e.link)}"/>
<updated>${stamp(Math.max(e.updated, ...e.notes.map(noteDay)))}</updated>
<content type="html">${xml(picturesHtml(e) + entryHtml(e.content) +
    e.notes.map((n) =>
    `${noteHtml(n, 3, SITE)}\n`).join(""))}</content>
</entry>
`).join("")}</feed>
`;
}

/* The revisions with events, newest first, with their summaries. */
/* No notes, or no pictures, for a feed that has none to give. */
const NONE = (): never[] => [];

export function revisionsFeed(rows: ChangeRow[],
    notes: (serial: number) => Note[] = NONE,
    pictures: (serial: number) => Picture[] = NONE): string {
	return atom(`${FEED_IDS}/feed`, "Root zone changes", `${SITE}/feed`,
	    `${SITE}/`, rows.map((r) => ({
		id: `${FEED_IDS}/${r.serial}`,
		title: title(headlineOf(r)),
		link: `${SITE}/${r.serial}`,
		updated: rebuilt(r.fetched_at),
		content: shorten(r.summary, `${SITE}/${r.serial}`),
		notes: notes(r.serial),
		pictures: pictures(r.serial),
		serial: r.serial,
	    })));
}

/* One TLD's changes, newest first. */
export function tldFeed(tld: string,
    rows: { serial: number; text: string; fetched_at: number }[],
    notes: (serial: number) => Note[] = NONE,
    pictures: (serial: number) => Picture[] = NONE): string {
	const self = `${SITE}/tld/${tld}/feed`;
	return atom(`${FEED_IDS}/tld/${tld}/feed`,
	    `Root zone changes for ${where(tld)}`, self,
	    `${SITE}/`, rows.map((r) => ({
		id: `${FEED_IDS}/${r.serial}#${tld}`,
		title: `${where(tld)} in root zone ${r.serial}`,
		link: `${SITE}/${r.serial}`,
		updated: rebuilt(r.fetched_at),
		content: shorten(lineText({ tld, text: r.text }, r.serial),
		    `${SITE}/${r.serial}`),
		notes: notes(r.serial),
		pictures: pictures(r.serial),
		serial: r.serial,
	    })));
}
