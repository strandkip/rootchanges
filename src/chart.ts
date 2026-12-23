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
 * What the charts share: a plot of days against a count or a share,
 * with gridlines, a time axis, names at the right pushed apart to be
 * legible, and a transparent column per step whose title says what it
 * holds, for hover. All SVG, no JavaScript; the colours are the
 * categorical slots s1 to s8 in the page's stylesheet.
 */

import { isoDay } from "./coverage.ts";
import { thousands } from "./summary.ts";

/* Text for markup: in an element or a quoted attribute. */
export function esc(s: string): string {
	return s.replace(/&/g, "&amp;").replace(/</g, "&lt;")
	    .replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

export const LEFT = 44, PLOT = 600, RIGHT = 172, TOP = 8, BOTTOM = 20;
const DAY_MS = 86400000;

/* A round step for about n gridlines up to max. */
export function niceStep(max: number, n = 4): number {
	const raw = Math.max(max, 1) / n;
	const p = 10 ** Math.floor(Math.log10(raw));
	for (const m of [1, 2, 2.5, 5, 10])
		if (m * p >= raw)
			return m * p;
	return 10 * p;
}

export interface Frame {
	first: number;		/* the first day */
	end: number;		/* the day after the last */
	ymax: number;
	height: number;
	x: (day: number) => number;
	y: (v: number) => number;
	grid: number[];		/* the gridlines' y, the axis included */
	brk: Break | null;	/* the break in the time axis, if any */
	out: string[];
}

/* The days of a break in the time axis: from the first missing to the next held. */
export interface Break {
	from: number;
	next: number;
}

/* How wide a break in the time axis is drawn. */
export const BREAK_WIDTH = 12;

/*
 * The one gap worth breaking the time axis for, if any: the longest,
 * when it is a month or more and at least a tenth of the whole span, so
 * that the days held get the room. Only one, so that the axis stays
 * easy to read.
 */
export function pickBreak(held: number[]): Break | null {
	if (held.length < 2)
		return null;
	let best: Break | null = null;
	for (let i = 1; i < held.length; i++)
		if (best === null || held[i] - held[i - 1] > best.next - best.from + 1)
			best = { from: held[i - 1] + 1, next: held[i] };
	const span = held[held.length - 1] + 1 - held[0];
	return best !== null && best.next - best.from >= 30 &&
	    (best.next - best.from) * 10 >= span ? best : null;
}

/*
 * Where day d starts, from first to last, with any break squeezed to
 * BREAK_WIDTH. The last day is drawn at least a pixel wide, so that
 * the newest revision shows even when it is one day in thousands.
 */
function dayScale(first: number, last: number, brk: Break | null):
    (d: number) => number {
	const end = last + 1;
	const cut = brk === null ? 0 : brk.next - brk.from;
	const room = PLOT - (brk === null ? 0 : BREAK_WIDTH);
	const k = room / (end - first - cut);
	const raw = (d: number) => brk === null || d < brk.from ?
	    LEFT + (d - first) * k : d >= brk.next ?
	    LEFT + (brk.from - first) * k + BREAK_WIDTH + (d - brk.next) * k :
	    LEFT + (brk.from - first) * k + BREAK_WIDTH * (d - brk.from) / cut;
	return (d) => +(d === last ? Math.min(raw(d), LEFT + PLOT - 1) :
	    raw(d)).toFixed(1);
}

/*
 * The frame for days first to last, with gridlines up to top: counts by
 * default, or percentages from 0 to 100.
 */
export function frame(first: number, last: number, top: number,
    height = 180, percent = false, held: number[] = []): Frame {
	const end = last + 1;
	const brk = pickBreak(held);
	const step = percent ? 25 : niceStep(top);
	const ymax = percent ? 100 : Math.ceil(top / step) * step || step;
	const x = dayScale(first, last, brk);
	const y = (v: number) => +(TOP + height - v / ymax * height).toFixed(1);
	const out: string[] = [], grid: number[] = [];
	for (let v = 0; v <= ymax; v += step) {
		grid.push(y(v));
		out.push(`<line x1="${LEFT}" x2="${LEFT + PLOT}" y1="${y(v)}" ` +
		    `y2="${y(v)}" class="grid"/>`);
		out.push(`<text x="${LEFT - 4}" y="${y(v) + 3}" class="tick" ` +
		    `text-anchor="end">${thousands(v)}${percent ? "%" : ""}</text>`);
	}
	axis(out, x, first, last, TOP + height, brk);
	return { first, end, ymax, height, x, y, grid, brk, out };
}

/* A frame for days first to last with no gridlines, height tall. */
export function timeFrame(first: number, last: number, height: number,
    held: number[] = []): Frame {
	const end = last + 1;
	const brk = pickBreak(held);
	const x = dayScale(first, last, brk);
	const out: string[] = [`<line x1="${LEFT}" x2="${LEFT + PLOT}" ` +
	    `y1="${TOP + height}" y2="${TOP + height}" class="grid"/>`];
	axis(out, x, first, last, TOP + height, brk);
	return { first, end, ymax: height, height, x, y: (v) => v,
	    grid: [TOP + height], brk, out };
}

/* The longest span, in days, whose axis is marked month by month. */
export const MONTHLY_DAYS = 731;
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug",
    "Sep", "Oct", "Nov", "Dec"];

/*
 * The time axis, under base: the first and last day, and each new year
 * between, or each new month on a short chart. Every 1 January gets a tick, so that it is plain where each
 * year begins; those labelled get a longer one, with the label centred
 * under it.
 */
function axis(out: string[], x: (d: number) => number, first: number,
    last: number, base: number, brk: Break | null): void {
	const end = last + 1;
	const ticks = new Map<number, string>([[first, isoDay(first)]]);
	const y0 = new Date(first * DAY_MS).getUTCFullYear();
	const y1 = new Date(last * DAY_MS).getUTCFullYear();
	/* The new years inside the break take no room, so they do not count. */
	let cut = 0;
	for (let yr = y0 + 1; brk !== null && yr <= y1; yr++) {
		const d = Date.UTC(yr, 0, 1) / DAY_MS;
		if (d >= brk.from && d < brk.next)
			cut++;
	}
	const every = Math.max(1, Math.ceil((y1 - y0 - cut) / 8));
	const years: number[] = [];
	/*
	 * A chart of two years or less gets a tick at the start of every
	 * month, named, and 1 January named by its year (Joe, 23 December
	 * 2026): a year's chart with only a tick at each new year says
	 * little about when in it things happened.
	 */
	const monthly = last - first <= MONTHLY_DAYS;
	const m0 = new Date(first * DAY_MS);
	for (let i = 1; monthly; i++) {
		const d = Date.UTC(m0.getUTCFullYear(), m0.getUTCMonth() + i, 1) /
		    DAY_MS;
		if (d > last)
			break;
		if (brk !== null && d >= brk.from && d < brk.next)
			continue;
		years.push(d);
		const m = new Date(d * DAY_MS).getUTCMonth();
		ticks.set(d, m === 0 ? String(new Date(d * DAY_MS)
		    .getUTCFullYear()) : MONTHS[m]);
	}
	for (let yr = y0 + 1; !monthly && yr <= y1; yr++) {
		const d = Date.UTC(yr, 0, 1) / DAY_MS;
		/* No year inside the break: it would sit on the squiggle. */
		if (brk !== null && d >= brk.from && d < brk.next)
			continue;
		years.push(d);
		if ((yr - y0) % every === 0)
			ticks.set(d, String(yr));
	}
	if (last !== first)
		ticks.set(last, isoDay(last));
	/* The ends first; a year whose label would touch another is left out. */
	const order = [...ticks.keys()].sort((a, b) =>
	    Number(b === first || b === last) - Number(a === first || a === last) ||
	    a - b);
	const placed: [number, number][] = [];
	const labelled = new Set<number>();
	for (const d of order) {
		const label = ticks.get(d)!;
		/*
		 * Each label is centred on its tick, the ends' too, which
		 * overhang the plot into the margins (Joe, 20 December 2026).
		 * The last day's tick is where its step ends.
		 */
		const year = d !== first && d !== last;
		const tx = d === last && d !== first ? x(end) : x(d);
		const w = label.length * 6;
		const from = tx - w / 2;
		if (placed.some(([a, b]) => from < b + 6 && from + w > a - 6))
			continue;
		placed.push([from, from + w]);
		if (year)
			labelled.add(d);
		out.push(`<text x="${tx}" y="${base + 14}" class="tick" ` +
		    `text-anchor="middle">${label}</text>`);
	}
	/* The marks: each end, and each year's or month's start, longer if labelled. */
	const marks = [x(first), x(end), ...years.map((d) => x(d))];
	out.push(`<path d="${marks.map((m, i) => `M${m},${base}v${i < 2 ||
	    labelled.has(years[i - 2]) ? 5 : 3}`).join("")}" class="mark"/>`);
}

export interface Name {
	want: number;		/* where the label would go, ideally */
	slot: string;		/* its colour: s1 to s8, or other */
	text: string;
}

/*
 * Names at the right, each with a swatch of its colour, as near as can
 * be to where each wants to be but never closer than 13 units, and all
 * inside the plot.
 */
export function names(f: Frame, list: Name[]): void {
	const sorted = list.slice().sort((a, b) => b.want - a.want);
	const ly = sorted.map((n) => n.want);
	for (let i = 1; i < ly.length; i++)
		ly[i] = Math.min(ly[i], ly[i - 1] - 13);
	for (let i = ly.length - 1; i >= 0; i--)
		ly[i] = Math.max(ly[i], TOP + 9 + (ly.length - 1 - i) * 13);
	const lx = LEFT + PLOT + 6;
	sorted.forEach((n, i) => {
		f.out.push(`<rect x="${lx}" y="${ly[i] - 8}" width="8" height="8" ` +
		    `rx="2" class="${n.slot}"/><text x="${lx + 12}" y="${ly[i]}" ` +
		    `class="name">${esc(n.text)}</text>`);
	});
}

/* One transparent column per step, from its day to the next. */
export function hits(f: Frame, days: number[], title: (i: number) => string):
    void {
	days.forEach((d, i) => {
		const x0 = f.x(d), x1 = f.x(days[i + 1] ?? f.end);
		f.out.push(`<rect x="${x0}" y="${TOP}" width="${+(x1 - x0)
		    .toFixed(1)}" height="${f.height}" class="hit"><title>` +
		    `${esc(title(i))}</title></rect>`);
	});
}

/*
 * Days with no revision in the archive, blanked: a column of the
 * page's background over whatever the steps either side drew, so that a
 * gap shows as a gap and not as the day before carried on. The frame's
 * gridlines are drawn again across it, so that they run on unbroken.
 * days is every day held, in order, not the thinned points, which can
 * be far apart with nothing missing between them. A gap narrower than
 * a pixel is left out: drawn, it only speckles the lines it crosses,
 * and cannot be seen as a gap at this scale. /coverage lists them all.
 * none says what is missing, in each gap's title.
 */
export function gaps(f: Frame, days: number[],
    none = "No revision held"): void {
	const top = TOP, bottom = TOP + f.height;
	days.forEach((d, i) => {
		const next = days[i + 1];
		const g = next === undefined ? null : gapSpan(f, d, next);
		if (g === null)
			return;
		const [x0, x1] = g, w = +(x1 - x0).toFixed(1);
		/* The break in the axis: two strokes across the axis. */
		const mark = f.brk !== null && f.brk.next === next ? (() => {
			const m = +((x0 + x1) / 2).toFixed(1), y = bottom;
			return `<path d="M${m - 5},${y + 4}L${m - 1},${y - 4}` +
			    `M${m + 1},${y + 4}L${m + 5},${y - 4}" class="brk"/>`;
		})() : "";
		f.out.push(`<g class="gap"><title>${esc(next === d + 2 ?
		    `${none} for ${isoDay(d + 1)}` :
		    `${none} from ${isoDay(d + 1)} to ` +
		    `${isoDay(next - 1)}`)}</title>` +
		    `<rect x="${x0}" y="${top}" width="${w}" ` +
		    `height="${bottom - top}"/>` +
		    /* The gridlines go on across it. */
		    f.grid.map((y) => `<line x1="${x0}" x2="${x1}" y1="${y}" ` +
		    `y2="${y}" class="grid"/>`).join("") + mark + "</g>");
	});
}

/*
 * The columns of a gap between days held d and next, or null if it is
 * too narrow to show. The day held before it keeps at least a pixel,
 * so that a lone revision among gaps can be seen.
 */
export function gapSpan(f: Frame, d: number, next: number):
    [number, number] | null {
	if (next <= d + 1)
		return null;
	const x0 = +Math.max(f.x(d + 1), f.x(d) + 1).toFixed(1), x1 = f.x(next);
	return x1 - x0 < 1 ? null : [x0, x1];
}

/* The finished SVG, labelled for screen readers. */
export function svg(f: Frame, cls: string, label: string): string {
	const width = LEFT + PLOT + RIGHT, height = TOP + f.height + BOTTOM;
	return `<svg class="chart ${cls}" viewBox="0 0 ${width} ${height}" ` +
	    `width="${width}" height="${height}" role="img" ` +
	    `aria-label="${esc(label)}" xmlns="http://www.w3.org/2000/svg">\n` +
	    `${f.out.join("\n")}\n</svg>`;
}

/* "2026-12-19" or "2026-12-18 to 2026-12-19" */
export function span(f: Frame): string {
	return f.end - 1 === f.first ? isoDay(f.first) :
	    `${isoDay(f.first)} to ${isoDay(f.end - 1)}`;
}

/* At most this many steps are drawn; more are thinned evenly. */
export const MAX_STEPS = 620;

/*
 * And on the front page, where a chart is a small visualisation leading to
 * its theme's page: fewer steps, and no columns to hover over for a
 * day's numbers.
 */
export const SMALL_STEPS = 160;

export function thin<T>(points: T[], max = MAX_STEPS): T[] {
	if (points.length <= max)
		return points;
	const out: T[] = [];
	for (let i = 0; i < max - 1; i++)
		out.push(points[Math.floor(i * (points.length - 1) / (max - 1))]);
	out.push(points[points.length - 1]);
	return out;
}

/* The style the charts need, for the page's stylesheet. */
export const CHART_STYLE = `
svg.chart { max-width: 100%; height: auto; display: block; }
svg.chart .tick, svg.chart .name { font: 10px system-ui, sans-serif;
  fill: var(--dim); }
svg.chart .name { fill: var(--fg); }
svg.chart .grid { stroke: var(--line); stroke-width: 1; }
svg.chart .mark { stroke: var(--dim); stroke-width: 1; fill: none; }
svg.chart .s1 { fill: var(--s1); } svg.chart .s2 { fill: var(--s2); }
svg.chart .s3 { fill: var(--s3); } svg.chart .s4 { fill: var(--s4); }
svg.chart .s5 { fill: var(--s5); } svg.chart .s6 { fill: var(--s6); }
svg.chart .s7 { fill: var(--s7); } svg.chart .s8 { fill: var(--s8); }
svg.chart .other { fill: var(--dim); }
svg.chart path.area { fill-opacity: 0.2; }
svg.chart path.line { fill: none; stroke-width: 2; stroke-linejoin: round; }
svg.chart path.line.s1 { stroke: var(--s1); }
svg.chart path.line.s2 { stroke: var(--s2); }
svg.chart path.line.s3 { stroke: var(--s3); }
svg.chart path.line.s4 { stroke: var(--s4); }
svg.chart path.line.s5 { stroke: var(--s5); }
svg.chart path.line.s6 { stroke: var(--s6); }
svg.chart path.line.s7 { stroke: var(--s7); }
svg.chart path.line.s8 { stroke: var(--s8); }
svg.chart path.line.other { stroke: var(--dim); }
svg.chart .pale { fill-opacity: 0.35; }
svg.chart rect.rev { fill: transparent; stroke-width: 1.5; }
svg.chart rect.rev.s1 { stroke: var(--s1); }
svg.chart rect.rev.s2 { stroke: var(--s2); }
svg.chart .gap rect { fill: var(--bg); }
svg.chart .brk { stroke: var(--dim); stroke-width: 1.5; fill: none; }
svg.chart .hit { fill: transparent; }
svg.chart .hit:hover { fill: var(--fg); fill-opacity: 0.08; }
`;
