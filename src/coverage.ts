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
 * YYYYMMDDNN, or YYYYMMDD before 1999, so each revision says which day
 * it belongs to. A day is
 * held if any revision of that date is; the gaps are the runs of days
 * not held, from the earliest day held to today. Drawn as a calendar
 * strip, one row a year and one column a day, in SVG with no script.
 */

import { thousands } from "./summary.ts";

export const DAY_MS = 86400000;

/*
 * Revisions held for one date, YYYYMMDD as a number: how many, how
 * many sources hold each, the fewest of the day's, and the best and
 * worst confidence among them, each at its best copy's.
 */
export interface Held {
	date: number | null;	/* YYYYMMDD; null for a serial not a date */
	n: number;
	sources?: number;
	best?: number;
	low?: number;
}

/* A source being back-filled now, and what its newest copies span. */
export interface Filling {
	source: string;
	zones: number;		/* filed in the last hour */
	first: number;		/* serials */
	last: number;
}

/* How long a source counts as being back-filled after its last copy. */
export const FILLING_MS = 3600000;

export interface Run {
	from: number;	/* days since 1970 */
	to: number;	/* inclusive */
	n: number;	/* revisions a day; 0 for a gap */
	conf: number;	/* the day's lowest confidence; 0 for a gap */
}

/*
 * One year before ZONEMD, by how many sources hold its days: where
 * another source would add the most, since without ZONEMD confidence
 * comes from copies that agree.
 */
export interface YearNeed {
	year: number;
	from: number;		/* the first day counted, days since 1970 */
	to: number;		/* the last */
	days: number;		/* in the year, within the era */
	missing: number;	/* not held at all */
	one: number;		/* held from one source only */
	more: number;		/* from two or more */
}

export interface Coverage {
	first: number | null;	/* days since 1970 */
	last: number;		/* today */
	held: number;		/* days held */
	revisions: number;
	runs: Run[];		/* oldest first, gaps included */
	gaps: Run[];		/* oldest first */
	undated: number;	/* revisions whose serial is not a date */
	filling: Filling[];	/* sources being back-filled now */
	zonemd: number | null;	/* the first day held whose ZONEMD checks */
	need: YearNeed[];	/* the years before it, oldest first */
}

/*
 * A serial in one form, YYYYMMDDNN, for working with inside rootchanges
 * and never for showing (Joe, 23 December 2026). The root zone's
 * serials have been YYYYMMDDNN since 1999; before that, in 1993 and
 * 1994 at least, they were YYMMDD (930311; archives name the files
 * 19930311), which becomes 19YYMMDD99, as YYYYMMDD does YYYYMMDD99. That
 * could be mistaken for a published serial only if the same day had
 * been published in two forms. YYMMDD is taken for 1980 to 1999 alone.
 * Only the number of digits is checked,
 * and anything else is null, since serials come from the network and
 * this must not throw; whether it is a real day is dayOf's to say.
 */
export function normalSerial(serial: number | null): number | null {
	if (serial === null || !Number.isInteger(serial))
		return null;
	if (serial >= 1e9 && serial < 1e10)
		return serial;
	if (serial >= 800101 && serial < 1e6)
		return (19000000 + serial) * 100 + 99;
	return serial >= 1e7 && serial < 1e8 ? serial * 100 + 99 : null;
}

/* normalSerial in SQL, for a column named serial: NULL if no form. */
export const NORMAL_SERIAL_SQL = "(CASE WHEN serial >= 1000000000 AND " +
    "serial < 10000000000 THEN serial WHEN serial >= 10000000 AND " +
    "serial < 100000000 THEN serial * 100 + 99 WHEN serial >= 800101 " +
    "AND serial < 1000000 THEN (19000000 + serial) * 100 + 99 END)";

/* A serial's date, YYYYMMDD, unchecked, or null if it is not a date. */
export function serialDate(serial: number | null): number | null {
	const n = normalSerial(serial);
	return n === null ? null : Math.floor(n / 100);
}

/* serialDate in SQL, for a column named serial. */
export const SERIAL_DATE_SQL = `(${NORMAL_SERIAL_SQL} / 100)`;

/*
 * A serial's day, in days since 1970, or null if it is not a date. The
 * DNS is younger than 1980, so no root zone's serial is a date before
 * it; the upper bound keeps the year to four digits.
 */
export function dayOf(serial: number | null): number | null {
	const date = serialDate(serial);
	if (date === null)
		return null;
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
 * same number of revisions and the same lowest confidence run
 * together, and so do days not held.
 */
export function coverage(held: Held[], nowMs: number,
    filling: Filling[] = []): Coverage {
	const today = Math.floor(nowMs / DAY_MS);
	const byDay = new Map<number, { n: number; sources: number;
	    best: number; low: number }>();
	let undated = 0, revisions = 0;
	for (const h of held) {
		revisions += h.n;
		const day = dayOf(h.date);
		if (day === null || day > today) {
			undated += h.n;
			continue;
		}
		const was = byDay.get(day);
		const sources = h.sources ?? 1, best = h.best ?? 1,
		    low = h.low ?? 1;
		byDay.set(day, was === undefined ? { n: h.n, sources, best, low } :
		    { n: was.n + h.n, sources: Math.min(was.sources, sources),
		    best: Math.max(was.best, best), low: Math.min(was.low, low) });
	}
	const days = [...byDay.keys()].sort((a, b) => a - b);
	const first = days.length > 0 ? days[0] : null;
	const runs: Run[] = [];
	if (first !== null)
		for (let d = first; d <= today; d++) {
			const h = byDay.get(d);
			const n = h?.n ?? 0, conf = h?.low ?? 0;
			const last = runs[runs.length - 1];
			if (last !== undefined && last.n === n && last.conf === conf)
				last.to = d;
			else
				runs.push({ from: d, to: d, n, conf });
		}
	/* ZONEMD's era begins with the first day whose ZONEMD checks. */
	const zonemd = days.find((d) => byDay.get(d)!.best >= 5) ?? null;
	const need: YearNeed[] = [];
	if (first !== null) {
		const end = (zonemd ?? today + 1) - 1;
		for (let d = first; d <= end; d++) {
			const year = new Date(d * DAY_MS).getUTCFullYear();
			let y = need[need.length - 1];
			if (y === undefined || y.year !== year)
				need.push(y = { year, from: d, to: d, days: 0,
				    missing: 0, one: 0, more: 0 });
			const h = byDay.get(d);
			y.to = d;
			y.days++;
			if (h === undefined)
				y.missing++;
			else if (h.sources < 2)
				y.one++;
			else
				y.more++;
		}
	}
	return { first, last: today, held: days.length, revisions, runs,
	    gaps: runs.filter((r) => r.n === 0), undated, filling, zonemd,
	    need };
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

/* The sources being back-filled now, in a sentence, or "". */
export function fillingText(c: Coverage): string {
	if (c.filling.length === 0)
		return "";
	return "Being back-filled now: " + c.filling.map((f) =>
	    `${f.source}, ${plural(f.zones, "zone")} in the last hour, ` +
	    (f.first === f.last ? `serial ${f.first}` :
	    `serials ${f.first} to ${f.last}`)).join("; ") + ".";
}

const MONTH_NAMES = ["January", "February", "March", "April", "May",
    "June", "July", "August", "September", "October", "November",
    "December"];

function dayMonth(d: number): string {
	const t = new Date(d * DAY_MS);
	return `${t.getUTCDate()} ${MONTH_NAMES[t.getUTCMonth()]}`;
}

/*
 * A year's label in the table: the year, and, where the era starts or
 * ends inside it, the days it covers, so that a short year's counts
 * are not taken for the whole year's.
 */
export function yearLabel(y: YearNeed): string {
	const jan1 = Math.round(Date.UTC(y.year, 0, 1) / DAY_MS),
	    dec31 = Math.round(Date.UTC(y.year, 11, 31) / DAY_MS);
	if (y.from === jan1 && y.to === dec31)
		return String(y.year);
	if (y.from === y.to)
		return `${y.year} (${dayMonth(y.from)} only)`;
	if (y.to === dec31)
		return `${y.year} (from ${dayMonth(y.from)})`;
	if (y.from === jan1)
		return `${y.year} (to ${dayMonth(y.to)})`;
	return `${y.year} (${dayMonth(y.from)} to ${dayMonth(y.to)})`;
}

/* The years before ZONEMD that another source would help most. */
export const NEEDIEST = 5;

/*
 * Where another source would add the most, in a sentence: days not
 * held first, since any copy beats none, then days only one source
 * holds, which no second copy has yet agreed with.
 */
export function needText(c: Coverage): string {
	if (c.need.length === 0)
		return "";
	const era = c.zonemd === null ? "Every day held so far is before " +
	    "the first whose ZONEMD checks, so confidence comes from " +
	    "sources that agree." : `Before ${isoDay(c.zonemd)}, the first ` +
	    "day held whose ZONEMD checks, confidence comes from sources " +
	    "that agree.";
	const want = c.need.filter((y) => y.missing + y.one > 0)
	    .sort((a, b) => b.missing - a.missing || b.one - a.one ||
	    a.year - b.year).slice(0, NEEDIEST);
	return want.length === 0 ? `${era} Every day before it is held ` +
	    "from two or more sources." : `${era} Another source would help ` +
	    "most in " + want.map((y) => `${y.year} (${plural(y.missing,
	    "day")} not held, ${thousands(y.one)} from one source)`)
	    .join(", ") + ".";
}

/* Layout: a label column, then one column a day; one row a year. */
const LABEL = 44, COL = 2, ROW = 14, GAP = 6, TOP = 16;
const MONTHS = "JFMAMJJASOND";

/*
 * The class a run is drawn with: a gap, or the day's lowest confidence,
 * standing out more from the page the higher it is: 5 (ZONEMD and
 * DNSSEC), 4 (DNSSEC only), anything less.
 */
function shade(r: Run): string {
	return r.n === 0 ? "gap" : r.conf >= 5 ? "h3" : r.conf >= 4 ? "h2" :
	    "h1";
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
			    `${plural(r.n, "revision")} a day, confidence ${r.conf}`;
			out.push(`<rect x="${LABEL + doy * COL}" y="${top}" ` +
			    `width="${(end - from + 1) * COL}" height="${ROW}" ` +
			    `class="${shade(r)}"><title>${runText({ from, to: end,
			    n: r.n, conf: r.conf })}: ${what}</title></rect>`);
			from = end + 1;
		}
	}
	return `<svg class="strip" viewBox="0 0 ${width} ${height}" ` +
	    `width="${width}" height="${height}" role="img" ` +
	    `aria-label="${coverageText(c).replace(/"/g, "&quot;")}" ` +
	    `xmlns="http://www.w3.org/2000/svg">\n${out.join("\n")}\n</svg>`;
}

/*
 * The small visualisation of coverage, for the front page: a bar a year,
 * its height the share of the year's days held, stacked by each day's
 * lowest confidence as the strip shades it, highest at the bottom.
 * The first year counts from the first day held, the last to today.
 */
export function yearBars(c: Coverage): string {
	if (c.first === null)
		return "";
	const y0 = new Date(c.first * DAY_MS).getUTCFullYear();
	const y1 = new Date(c.last * DAY_MS).getUTCFullYear();
	const n = y1 - y0 + 1, W = 776, H = 60, TOPS = 4, LAB = 14;
	const slot = W / n, bar = Math.max(slot - 2, 1);
	const held = new Map<number, number[]>();	/* year: [h3, h2, h1] */
	for (const r of c.runs) {
		if (r.n === 0)
			continue;
		const i = r.conf >= 5 ? 0 : r.conf >= 4 ? 1 : 2;
		for (let d = r.from; d <= r.to; d++) {
			const y = new Date(d * DAY_MS).getUTCFullYear();
			const a = held.get(y) ?? [0, 0, 0];
			a[i]++;
			held.set(y, a);
		}
	}
	const out: string[] = [];
	for (let y = y0; y <= y1; y++) {
		const from = Math.max(Date.UTC(y, 0, 1) / DAY_MS, c.first);
		const to = Math.min(Date.UTC(y + 1, 0, 1) / DAY_MS - 1, c.last);
		const days = to - from + 1, a = held.get(y) ?? [0, 0, 0];
		const x = +((y - y0) * slot).toFixed(1);
		let top = TOPS + H;
		const parts: string[] = [];
		a.forEach((k, i) => {
			if (k === 0)
				return;
			const h = k / days * H;
			top -= h;
			parts.push(`<rect x="${x}" y="${+top.toFixed(1)}" width="` +
			    `${+bar.toFixed(1)}" height="${+h.toFixed(1)}" class="` +
			    `${["h3", "h2", "h1"][i]}"/>`);
		});
		const total = a[0] + a[1] + a[2];
		out.push(`<g><title>${y}: ${plural(total, "day")} held of ` +
		    `${days}</title><rect x="${x}" y="${TOPS}" width="` +
		    `${+bar.toFixed(1)}" height="${H}" class="none"/>` +
		    `${parts.join("")}</g>`);
		/* The ends, and every fifth year not crowding them. */
		if (y === y0 || y === y1 || (y % 5 === 0 && y - y0 > 2 &&
		    y1 - y > 2))
			out.push(`<text x="${x}" y="${TOPS + H + LAB - 2}" ` +
			    `class="tick">${y}</text>`);
	}
	return `<svg class="strip years" viewBox="0 0 ${W} ${TOPS + H + LAB}" ` +
	    `width="${W}" height="${TOPS + H + LAB}" role="img" aria-label="` +
	    `Days held each year, ${y0} to ${y1}" ` +
	    `xmlns="http://www.w3.org/2000/svg">\n${out.join("\n")}\n</svg>`;
}

/* The style the strip needs, for the page's stylesheet. */
export const STRIP_STYLE = `
svg.strip { max-width: 100%; height: auto; display: block; }
svg.strip .tick { font: 10px system-ui, sans-serif; fill: var(--dim); }
svg.strip .gap { fill: var(--gap); }
svg.strip .none { fill: var(--line); fill-opacity: 0.5; }
svg.strip .h1 { fill: var(--h1); }
svg.strip .h2 { fill: var(--h2); }
svg.strip .h3 { fill: var(--h3); }
`;
