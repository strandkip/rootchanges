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
 * Notes (decision 0015): words of a person's own, with links, about an
 * event, a TLD, or a span of dates. Each is a file in notes/, kept in
 * git so that its history is public; `make notes` reads them into
 * src/notes.data.ts, which the Worker is built with and which is
 * committed with them. The format is in notes/README.md.
 */

import { esc } from "./chart.ts";
import { type Kind } from "./events.ts";
import { normalSerial, serialDate } from "./coverage.ts";

export const KINDS: Kind[] = ["tld-added", "tld-removed", "ns", "glue",
    "signed", "unsigned", "ds-algorithm", "ds", "key-added", "key-removed",
    "key-revoked", "root-servers", "root-addresses", "soa", "zonemd",
    "compliance"];

export type About =
    | { kind: "event"; serial: number; event: Kind; tld: string }
    | { kind: "tld"; tld: string; from: string | null; to: string | null }
    | { kind: "span"; from: string; to: string };

export interface Note {
	id: string;		/* its file's name, less .md */
	title: string;
	author: string;
	written: string;	/* YYYY-MM-DD */
	revised: string | null;	/* YYYY-MM-DD, when changed since */
	about: About[];
	links: { url: string; title: string }[];
	body: string[];		/* paragraphs */
}

/* Where git shows each note's changes. */
export const HISTORY =
    "https://github.com/strandkip/rootchanges/commits/main/notes/";

export class NoteError extends Error {}

const DATE = /^[0-9]{4}-[0-9]{2}-[0-9]{2}$/;
const TLD = /^(?:\.|[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)$/;
const ID = /^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?$/;
const URL_RE = /^https:\/\/[^\s<>"]+$/;

function date(s: string, where: string): string {
	const t = Date.parse(`${s}T00:00:00Z`);
	if (!DATE.test(s) || Number.isNaN(t) ||
	    new Date(t).toISOString().slice(0, 10) !== s)
		throw new NoteError(`${where}: ${s} is not a date, YYYY-MM-DD`);
	return s;
}

function about(v: string, where: string): About {
	const w = v.split(/\s+/);
	if (w[0] === "event" && w.length === 4) {
		const serial = Number(w[1]);
		if (!/^[0-9]+$/.test(w[1]) || normalSerial(serial) === null)
			throw new NoteError(`${where}: ${w[1]} is not a serial`);
		if (!(KINDS as string[]).includes(w[2]))
			throw new NoteError(`${where}: ${w[2]} is not a kind of ` +
			    `event: ${KINDS.join(", ")}`);
		if (!TLD.test(w[3]))
			throw new NoteError(`${where}: ${w[3]} is not a TLD, or .`);
		return { kind: "event", serial, event: w[2] as Kind, tld: w[3] };
	}
	if (w[0] === "tld" && (w.length === 2 || (w.length === 6 &&
	    w[2] === "from" && w[4] === "to"))) {
		if (!TLD.test(w[1]) || w[1] === ".")
			throw new NoteError(`${where}: ${w[1]} is not a TLD`);
		const from = w.length === 6 ? date(w[3], where) : null;
		const to = w.length === 6 ? date(w[5], where) : null;
		if (from !== null && to !== null && to < from)
			throw new NoteError(`${where}: ${to} is before ${from}`);
		return { kind: "tld", tld: w[1], from, to };
	}
	if (w[0] === "from" && w.length === 4 && w[2] === "to") {
		const from = date(w[1], where), to = date(w[3], where);
		if (to < from)
			throw new NoteError(`${where}: ${to} is before ${from}`);
		return { kind: "span", from, to };
	}
	if (w[0] === "on" && w.length === 2) {
		const on = date(w[1], where);
		return { kind: "span", from: on, to: on };
	}
	throw new NoteError(`${where}: about what? "event SERIAL KIND TLD", ` +
	    `"tld NAME", "tld NAME from DATE to DATE", "from DATE to DATE" ` +
	    `or "on DATE"`);
}

/*
 * A note from its file: a header of "key: value" lines between two
 * lines of "---", then paragraphs separated by blank lines.
 */
export function parseNote(file: string, text: string): Note {
	const id = file.replace(/^.*\//, "").replace(/\.md$/, "");
	if (!ID.test(id))
		throw new NoteError(`${file}: a note's name is lower-case ` +
		    "letters, digits and hyphens, then .md");
	const lines = text.replace(/\r\n/g, "\n").split("\n");
	if (lines[0] !== "---")
		throw new NoteError(`${file}:1: a note begins with ---`);
	const end = lines.indexOf("---", 1);
	if (end < 0)
		throw new NoteError(`${file}: its header has no closing ---`);
	const n: Note = { id, title: "", author: "", written: "",
	    revised: null, about: [], links: [], body: [] };
	for (let i = 1; i < end; i++) {
		const where = `${file}:${i + 1}`;
		const m = /^([a-z]+):\s*(.*?)\s*$/.exec(lines[i]);
		if (m === null)
			throw new NoteError(`${where}: not "key: value"`);
		const [, k, v] = m;
		if (v === "")
			throw new NoteError(`${where}: ${k} has no value`);
		const once = (x: string) => {
			if (x !== "")
				throw new NoteError(`${where}: ${k} given twice`);
		};
		if (k === "title") {
			once(n.title);
			n.title = v;
		} else if (k === "author") {
			once(n.author);
			n.author = v;
		} else if (k === "written") {
			once(n.written);
			n.written = date(v, where);
		} else if (k === "revised") {
			once(n.revised ?? "");
			n.revised = date(v, where);
		} else if (k === "about")
			n.about.push(about(v, where));
		else if (k === "link") {
			const sp = v.indexOf(" ");
			const url = sp < 0 ? v : v.slice(0, sp);
			const title = sp < 0 ? "" : v.slice(sp + 1).trim();
			if (!URL_RE.test(url) || title === "")
				throw new NoteError(`${where}: a link is an https URL ` +
				    "and then its title");
			n.links.push({ url, title });
		} else
			throw new NoteError(`${where}: ${k} is not one of title, ` +
			    "author, written, revised, about, link");
	}
	for (const k of ["title", "author", "written"] as const)
		if (n[k] === "")
			throw new NoteError(`${file}: no ${k}`);
	if (n.about.length === 0)
		throw new NoteError(`${file}: about nothing`);
	if (n.revised !== null && n.revised < n.written)
		throw new NoteError(`${file}: revised before it was written`);
	n.body = lines.slice(end + 1).join("\n").split(/\n[ \t]*\n/)
	    .map((p) => p.trim().replace(/\s*\n\s*/g, " "))
	    .filter((p) => p !== "");
	if (n.body.length === 0)
		throw new NoteError(`${file}: no words`);
	return n;
}

/* A revision's date, YYYY-MM-DD, from its serial, or null. */
function isoOf(serial: number): string | null {
	const d = serialDate(serial);
	return d === null ? null : `${Math.floor(d / 10000)}-` +
	    `${String(Math.floor(d / 100) % 100).padStart(2, "0")}-` +
	    `${String(d % 100).padStart(2, "0")}`;
}

const within = (d: string | null, from: string | null, to: string | null) =>
    from === null || (d !== null && d >= from && d <= (to ?? from));

/*
 * The notes about a revision: those about one of its events, or about
 * a TLD one of its events concerns, on its date if a span is given;
 * with spans as well, those whose dates take in its own.
 */
export function notesFor(notes: Note[], serial: number,
    events: { kind: string; tld: string }[], spans: boolean): Note[] {
	const d = isoOf(serial);
	return notes.filter((n) => n.about.some((a) =>
	    a.kind === "event" ? a.serial === serial && events.some((e) =>
	    e.kind === a.event && e.tld === a.tld) :
	    a.kind === "tld" ? events.some((e) => e.tld === a.tld) &&
	    within(d, a.from, a.to) :
	    spans && within(d, a.from, a.to)));
}

/* What a note is about that names an event nothing held matches. */
export function unmatchedOf(n: Note,
    held: Map<number, { kind: string; tld: string }[]>): About[] {
	return n.about.filter((a) => a.kind === "event" &&
	    !(held.get(a.serial) ?? []).some((e) => e.kind === a.event &&
	    e.tld === a.tld));
}

/* The serials a note's events are in. */
export const serialsOf = (n: Note): number[] => n.about.flatMap((a) =>
    a.kind === "event" ? [a.serial] : []);

/* The last day a note changed, for a feed entry's updated time. */
export function noteDay(n: Note): number {
	return Date.parse(`${n.revised ?? n.written}T00:00:00Z`);
}

/* Text with [words](https://…) and bare https addresses as links. */
function inline(s: string): string {
	const out: string[] = [];
	const re = /\[([^\]]+)\]\((https:\/\/[^\s)<>"]+)\)|https:\/\/[^\s<>"]+/g;
	let at = 0;
	for (const m of s.matchAll(re)) {
		out.push(esc(s.slice(at, m.index)));
		if (m[1] !== undefined)
			out.push(`<a href="${esc(m[2])}">${esc(m[1])}</a>`);
		else {
			const u = m[0].replace(/[.,;:!?)]+$/, "");
			out.push(`<a href="${esc(u)}">${esc(u)}</a>` +
			    esc(m[0].slice(u.length)));
		}
		at = (m.index ?? 0) + m[0].length;
	}
	out.push(esc(s.slice(at)));
	return out.join("");
}

/* What a note is about, in words. */
export function aboutText(a: About): string {
	return a.kind === "event" ? `${a.event} at ` +
	    `${a.tld === "." ? "the root zone's apex" : `.${a.tld}`} in ` +
	    `root zone ${a.serial}` : a.kind === "tld" ? `.${a.tld}` +
	    (a.from === null ? "" : a.from === a.to ? ` on ${a.from}` :
	    ` from ${a.from} to ${a.to}`) : a.from === a.to ? a.from :
	    `${a.from} to ${a.to}`;
}

/* A note, in HTML, with its heading at the level given. */
export function noteHtml(n: Note, h = 3, site = ""): string {
	return `<section class="note">
<h${h} id="${n.id}">${esc(n.title)}</h${h}>
${n.body.map((p) => `<p>${inline(p)}</p>`).join("\n")}
${n.links.length === 0 ? "" : `<ul>\n${n.links.map((l) =>
	    `<li><a href="${esc(l.url)}">${esc(l.title)}</a></li>`).join("\n")}
</ul>\n`}<p class="dim">${esc(n.author)}, ${n.written}${n.revised ===
	    null ? "" : `, revised ${n.revised}`}. About ${esc(n.about
	    .map(aboutText).join("; "))}. <a href="${HISTORY}${n.id}.md">Its ` +
	    `history</a>, and <a href="${site}/notes#${n.id}">all notes</a>.` +
	    "</p>\n</section>";
}

/* The same, as text. */
export function noteText(n: Note, site: string): string[] {
	return [n.title, "", ...n.body.flatMap((p) => [p, ""]),
	    ...n.links.map((l) => `- ${l.title}: ${l.url}`),
	    ...(n.links.length === 0 ? [] : [""]),
	    `${n.author}, ${n.written}${n.revised === null ? "" :
	    `, revised ${n.revised}`}. About ${n.about.map(aboutText)
	    .join("; ")}. Its history: ${HISTORY}${n.id}.md`];
}

/* Notes, newest first by what they are about. */
export function byDate(notes: Note[]): Note[] {
	const key = (n: Note) => n.about.map((a) => a.kind === "event" ?
	    isoOf(a.serial) ?? "" : a.from ?? "").sort()[0] ?? "";
	return [...notes].sort((a, b) => key(b).localeCompare(key(a)) ||
	    a.id.localeCompare(b.id));
}
