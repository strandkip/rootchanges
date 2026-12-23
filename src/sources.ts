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
 * Where the revisions come from: each source that may be shown, with
 * its credit and how much of the root zone's history it covers.
 */

import { dayOf } from "./coverage.ts";
import { thousands } from "./summary.ts";

export interface SourceRow {
	name: string;
	title: string;
	url: string;
	credit: string;
	terms: string;		/* what its terms allow, as far as known */
	derived: number;	/* 1 if its terms allow datasets derived from it */
}

/* How many serials a source holds on a day, as in Held. */
export interface SourceHeld {
	origin: string;
	date: number | null;	/* YYYYMMDD; null for a serial not a date */
	n: number;
	first: number;		/* that day's lowest serial */
	last: number;		/* and highest */
}

export interface SourceStats extends SourceRow {
	zones: number;		/* distinct serials */
	earliest: number | null;
	latest: number | null;
	span: number;		/* days from the first held to the last */
	days: number;		/* days held among them */
	gaps: number;		/* runs of days missing between them */
	longest: number;	/* days in the longest */
}

/*
 * Each source's numbers, from its serials by day. Serials that are not
 * dates count as zones but not towards days, span or gaps.
 */
export function sourceStats(sources: SourceRow[], held: SourceHeld[]):
    SourceStats[] {
	return sources.map((s) => {
		const mine = held.filter((h) => h.origin === s.name);
		const days = [...new Set(mine.map((h) => dayOf(h.date))
		    .filter((d): d is number => d !== null))].sort((a, b) => a - b);
		let gaps = 0, longest = 0;
		for (let i = 1; i < days.length; i++) {
			const missing = days[i] - days[i - 1] - 1;
			if (missing > 0) {
				gaps++;
				longest = Math.max(longest, missing);
			}
		}
		return { ...s, zones: mine.reduce((a, h) => a + h.n, 0),
		    earliest: mine.length === 0 ? null :
		    Math.min(...mine.map((h) => h.first)),
		    latest: mine.length === 0 ? null :
		    Math.max(...mine.map((h) => h.last)),
		    span: days.length === 0 ? 0 : days[days.length - 1] - days[0] + 1,
		    days: days.length, gaps, longest };
	});
}

const plural = (n: number, one: string) =>
    `${thousands(n)} ${one}${n === 1 ? "" : "s"}`;

/* "4,980 zones, 2014030501 to 2021021201" */
export function heldText(s: SourceStats): string {
	return s.zones === 0 ? "nothing held yet" :
	    `${plural(s.zones, "zone")}, ${s.earliest} to ${s.latest}`;
}

/* "2,476 of 2,537 days (97.6%), 31 gaps, the longest 9 days" */
export function densityText(s: SourceStats): string {
	if (s.span === 0)
		return "no dated serials";
	const pc = (100 * s.days / s.span).toFixed(1);
	return `${thousands(s.days)} of ${plural(s.span, "day")} ` +
	    `(${pc}%), ` + (s.gaps === 0 ? "no gaps" :
	    `${plural(s.gaps, "gap")}, the longest ${plural(s.longest, "day")}`);
}
