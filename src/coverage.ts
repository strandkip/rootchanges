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
 * Where the archive has gaps. The root zone's serials are dates,
 * YYYYMMDDNN, so each revision says which day it belongs to. A day is
 * held if any revision of that date is; the gaps are the runs of days
 * not held, from the earliest day held to today. Drawn as a calendar
 * strip, one row a year and one column a day, in SVG with no script.
 */

import { thousands } from "./summary.ts";

export const DAY_MS = 86400000;

/* Revisions held for one date, YYYYMMDD as a number. */
export interface Held {
	date: number;
	n: number;
}

export interface Run {
	from: number;	/* days since 1970 */
	to: number;	/* inclusive */
	n: number;	/* revisions a day; 0 for a gap */
}

export interface Coverage {
	first: number | null;	/* days since 1970 */
	last: number;		/* today */
	held: number;		/* days held */
	revisions: number;
	runs: Run[];		/* oldest first, gaps included */
	gaps: Run[];		/* oldest first */
	undated: number;	/* revisions whose serial is not a date */
}

/*
 * A serial's day, in days since 1970, or null if it is not a date. The
 * DNS is younger than 1980, so no root zone's serial is a date before
 * it; the upper bound keeps the year to four digits.
 */
export function dayOf(serial: number): number | null {
	const date = Math.floor(serial / 100);
	const y = Math.floor(date / 10000), m = Math.floor(date / 100) % 100,
	    d = date % 100;
	if (y < 1980 || y > 2999 || m < 1 || m > 12 || d < 1)
		return null;
	const t = Date.UTC(y, m - 1, d);
	return new Date(t).getUTCDate() === d ? t / DAY_MS : null;
}

export function isoDay(day: number): string {
	return new Date(day * DAY_MS).toISOString().slice(0, 10);
}

/*
 * The runs of days from the first held to today: held days with the
 * same number of revisions run together, and so do days not held.
 */
export function coverage(held: Held[], nowMs: number): Coverage {
	const today = Math.floor(nowMs / DAY_MS);
	const byDay = new Map<number, number>();
	let undated = 0, revisions = 0;
	for (const h of held) {
		revisions += h.n;
		const day = dayOf(h.date * 100);
		if (day === null || day > today)
			undated += h.n;
		else
			byDay.set(day, (byDay.get(day) ?? 0) + h.n);
	}
	const days = [...byDay.keys()].sort((a, b) => a - b);
	const first = days.length > 0 ? days[0] : null;
	const runs: Run[] = [];
	if (first !== null)
		for (let d = first; d <= today; d++) {
			const n = byDay.get(d) ?? 0;
			const last = runs[runs.length - 1];
			if (last !== undefined && last.n === n)
				last.to = d;
			else
				runs.push({ from: d, to: d, n });
		}
	return { first, last: today, held: days.length, revisions, runs,
	    gaps: runs.filter((r) => r.n === 0), undated };
}

const plural = (n: number, one: string) =>
    `${thousands(n)} ${one}${n === 1 ? "" : "s"}`;

export function runText(r: Run): string {
	const len = r.to - r.from + 1;
	return r.from === r.to ? `${isoDay(r.from)} (1 day)` :
	    `${isoDay(r.from)} to ${isoDay(r.to)} (${plural(len, "day")})`;
}

/* The coverage in a sentence. */
export function coverageText(c: Coverage): string {
	if (c.first === null)
		return "Nothing held yet.";
	const span = c.last - c.first + 1;
	const longest = c.gaps.reduce<Run | null>((a, g) => a === null ||
	    g.to - g.from > a.to - a.from ? g : a, null);
	return `${plural(c.held, "day")} held of the ${plural(span, "day")} ` +
	    `from ${isoDay(c.first)} to ${isoDay(c.last)}, with ` +
	    `${plural(c.revisions - c.undated, "revision")}. ` +
	    (c.gaps.length === 0 ? "No gaps." :
	    `${plural(c.gaps.length, "gap")}; the longest is ` +
	    `${runText(longest as Run)}.`) +
	    (c.undated > 0 ? ` Not shown: ${plural(c.undated, "revision")} ` +
	    "whose serials are not dates up to today." : "");
}

/* Layout: a label column, then one column a day; one row a year. */
const LABEL = 44, COL = 2, ROW = 14, GAP = 6, TOP = 16;
const MONTHS = "JFMAMJJASOND";

/* The class a run is drawn with: a gap, or how many revisions a day. */
function shade(n: number): string {
	return n === 0 ? "gap" : n === 1 ? "h1" : n === 2 ? "h2" : "h3";
}

/*
 * The strip. Each run becomes one rectangle a year it spans, with a
 * title saying what it is; days before the first held, and after
 * today, are left out.
 */
export function strip(c: Coverage): string {
	if (c.first === null)
		return "";
	const y0 = new Date(c.first * DAY_MS).getUTCFullYear();
	const y1 = new Date(c.last * DAY_MS).getUTCFullYear();
	const width = LABEL + 366 * COL;
	const height = TOP + (y1 - y0 + 1) * (ROW + GAP);
	const out: string[] = [];
	for (let m = 0; m < 12; m++) {
		const x = LABEL + (Date.UTC(2001, m, 1) - Date.UTC(2001, 0, 1)) /
		    DAY_MS * COL;
		out.push(`<text x="${x}" y="11" class="tick">${MONTHS[m]}</text>`);
	}
	for (let y = y0; y <= y1; y++) {
		const top = TOP + (y - y0) * (ROW + GAP);
		out.push(`<text x="0" y="${top + ROW - 3}" class="tick">${y}</text>`);
	}
	for (const r of c.runs) {
		/* Split at the ends of years. */
		for (let from = r.from; from <= r.to;) {
			const y = new Date(from * DAY_MS).getUTCFullYear();
			const end = Math.min(r.to, Date.UTC(y + 1, 0, 1) / DAY_MS - 1);
			const doy = from - Date.UTC(y, 0, 1) / DAY_MS;
			const top = TOP + (y - y0) * (ROW + GAP);
			const what = r.n === 0 ? "not held" :
			    `${plural(r.n, "revision")} a day`;
			out.push(`<rect x="${LABEL + doy * COL}" y="${top}" ` +
			    `width="${(end - from + 1) * COL}" height="${ROW}" ` +
			    `class="${shade(r.n)}"><title>${runText({ from, to: end,
			    n: r.n })}: ${what}</title></rect>`);
			from = end + 1;
		}
	}
	return `<svg class="strip" viewBox="0 0 ${width} ${height}" ` +
	    `width="${width}" height="${height}" role="img" ` +
	    `aria-label="${coverageText(c).replace(/"/g, "&quot;")}" ` +
	    `xmlns="http://www.w3.org/2000/svg">\n${out.join("\n")}\n</svg>`;
}

/* The style the strip needs, for the page's stylesheet. */
export const STRIP_STYLE = `
svg.strip { max-width: 100%; height: auto; display: block; }
svg.strip .tick { font: 10px system-ui, sans-serif; fill: var(--dim); }
svg.strip .gap { fill: var(--gap); }
svg.strip .h1 { fill: var(--h1); }
svg.strip .h2 { fill: var(--h2); }
svg.strip .h3 { fill: var(--h3); }
`;
