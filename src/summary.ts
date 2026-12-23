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
 * The text summary of a revision: a heading, one line per delegation
 * that changed, and a footing. The first revision of the archive is a
 * baseline in one line, never twenty thousand additions, and a
 * revision that changed only signatures says so in one line too.
 */

import { type Line } from "./diff.ts";
import { type Event, headlineText } from "./events.ts";

export const SITE = "https://rootchanges.org";

/*
 * The site's first address, which answers with a redirect to SITE
 * (Joe, 21 December 2026). Atom IDs keep it, since an entry's ID must
 * never change (RFC 4287 section 4.2.6): a reader would show every
 * entry again.
 */
export const OLD_HOST = "rootchanges.strandkip.nl";
export const FEED_IDS = `https://${OLD_HOST}`;

export interface Changes {
	serial: number;
	previous: number | null;	/* null for a baseline */
	/*
	 * For a baseline that is not the first in the archive, the
	 * revision before it, held but too far back to compare (derive.ts,
	 * MAX_GAP_DAYS); null or absent otherwise.
	 */
	nearest?: number | null;
	fetchedAt: number;
	/* Where the copy worked from came from, and how well it was
	   checked (decision 0006). */
	origin: string;
	checks: number;
	tlds: number;
	lines: Line[];
	rrsig: { added: number; removed: number };
	nsec: { added: number; removed: number };
	events: Event[];	/* what happened, in sentences (events.ts) */
	/* When rootchanges learnt of it, if known (migration 0016). */
	found?: number | null;
}

export function when(ms: number): string {
	return new Date(ms).toISOString().replace("T", " ").slice(0, 16) +
	    " UTC";
}

/* 1442 as 1,442. */
export function thousands(n: number): string {
	return String(n).replace(/\B(?=(\d{3})+$)/g, ",");
}

/* The name a line goes under: the TLD, or the root zone's own records. */
export function where(tld: string): string {
	return tld === "." ? "the root zone" : tld;
}

/* One line standing alone, for a feed or a chat message. */
export function lineText(l: Line, serial: number): string {
	return `${where(l.tld)}: ${l.text.replace(/\.$/, "")} ` +
	    `(root zone ${serial}).`;
}

export function delegationsChanged(c: Changes): number {
	return c.lines.filter((l) => l.tld !== ".").length;
}

/* What a revision's title needs, as worked out or as kept in D1. */
export interface Headline {
	serial: number;
	previous: number | null;
	nearest?: number | null;	/* as in Changes */
	changed: number;	/* delegations changed */
	own: boolean;		/* the root zone's own records changed */
	signed: boolean;	/* any RRSIG added or removed */
	/* From the events; "" if none, null if not classified yet. */
	said: string | null;
}

export function headline(c: Changes): Headline {
	return { serial: c.serial, previous: c.previous,
	    nearest: c.nearest ?? null, changed: delegationsChanged(c),
	    own: c.lines.some((l) =>
	    l.tld === "."), signed: signaturesChanged(c),
	    said: headlineText(c.events) };
}

/* A one-line title, for a feed entry or a page. */
export function title(h: Headline): string {
	if (h.previous === null && typeof h.nearest === "number")
		return `Root zone ${h.serial}: too far from ${h.nearest} to compare`;
	if (h.previous === null)
		return `Root zone ${h.serial}: the first in the archive`;
	/*
	 * Events first: a revision whose records changed only in their
	 * serial and signatures can still have one, from its checks.
	 */
	if (h.said !== null && h.said !== "")
		return `Root zone ${h.serial}: ${h.said}`;
	if (h.changed === 0 && !h.own)
		return `Root zone ${h.serial}: ${h.signed ? "the serial and signatures" :
		    "the serial"} only`;
	return `Root zone ${h.serial}: ${smallText(h)}`;
}

/*
 * What changed, when no event says: TTLs and the like, or a revision
 * not yet classified.
 */
function smallText(h: Headline): string {
	const parts: string[] = [];
	if (h.changed > 0)
		parts.push(`${thousands(h.changed)} delegation` +
		    `${h.changed === 1 ? "" : "s"} changed`);
	if (h.own)
		parts.push("the root zone's own records changed");
	return parts.join(", ");
}

/*
 * Why a revision is not compared with the one before it: that one is
 * more than a week earlier (derive.ts, MAX_GAP_DAYS).
 */
export function farText(nearest: number): string {
	return `the revision before it in the archive, ${nearest}, is more ` +
	    "than a week earlier, too far back to compare, so no changes " +
	    "are worked out until the revisions between are filed";
}

/* How a revision was checked, by its checks (decision 0006). */
const CHECKED = ["not checked", "every signature checked",
    "ZONEMD and DNSSEC checked"];

/* Did signatures change, as they do in every signed revision? */
function signaturesChanged(c: Changes): boolean {
	return c.rrsig.added + c.rrsig.removed > 0;
}

export function summaryText(c: Changes): string {
	const link = `${SITE}/${c.serial}`;
	const head = `Root zone ${c.serial} (` + (c.origin === "rootchanges" ?
	    `fetched ${when(c.fetchedAt)}` : `from ${c.origin}, dated ` +
	    when(c.fetchedAt)) + `, ${CHECKED[c.checks] ?? `checks ${c.checks}`})`;
	if (c.previous === null && typeof c.nearest === "number")
		return `${head}: ${farText(c.nearest)}, with ` +
		    `${thousands(c.tlds)} TLDs. ${link}\n`;
	if (c.previous === null)
		return `${head}: the first in the archive, with ` +
		    `${thousands(c.tlds)} TLDs. ${link}\n`;
	const only = signaturesChanged(c) ? "the serial and signatures" :
	    "the serial";
	if (c.lines.length === 0 && c.events.length === 0)
		return `${head}: ${only} only since ${c.previous}. ${link}\n`;
	/* Events with no records changed come from its checks. */
	if (c.lines.length === 0)
		return `${head}, changes since ${c.previous}:\n\n` +
		    c.events.map((e) => `${e.text}\n`).join("") +
		    `\nIn its records, ${only} only. ${link}\n`;
	const h = headline(c);
	const said = c.events.length === 0 ? "" :
	    c.events.map((e) => `${e.text}\n`).join("") + "\nIn detail:\n\n";
	const foot = h.changed === 0 ? smallText(h) : smallText({ ...h,
	    own: false });
	return `${head}, changes since ${c.previous}:\n\n${said}` +
	    c.lines.map((l) => `  ${where(l.tld)}: ${l.text}\n`).join("") +
	    `\n${foot.charAt(0).toUpperCase() + foot.slice(1)}; ` +
	    `${thousands(c.tlds)} TLDs. ${link}\n`;
}

/*
 * Where a request to the site's first address goes now: the same path
 * and query at SITE, or null for a request to any other name.
 */
export function moved(url: URL): string | null {
	return url.hostname === OLD_HOST ?
	    `${SITE}${url.pathname}${url.search}` : null;
}

/*
 * The answer to a request to the site's first address, a permanent
 * redirect, with h, the site's usual headers, or null for a request to
 * any other name.
 */
export function movedResponse(url: URL, method: string, h: Headers):
    Response | null {
	const to = moved(url);
	if (to === null)
		return null;
	h.set("location", to);
	h.set("cache-control", "public, max-age=86400");
	return new Response(method === "HEAD" ? null : `Moved to ${to}\n`,
	    { status: 301, headers: h });
}
