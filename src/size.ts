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
 * The size of the root: how many TLDs of each type, day by day, as a
 * stacked step chart in SVG, with no JavaScript. Each day shows its
 * last revision. The types are IANA's, as src/stats.ts has them.
 */

import { type Kind, KINDS, KIND_NAMES } from "./stats.ts";
import { dayOf, isoDay } from "./coverage.ts";
import { thousands } from "./summary.ts";

export interface SizeRow {
	serial: number;
	cc: number;
	generic: number;
	special: number;
	test: number;
	idn: number;
}

export interface SizePoint {
	day: number;
	serial: number;
	kinds: Record<Kind, number>;
	idn: number;
	total: number;
}

/* Rows in serial order to points, leaving out serials that are not dates. */
export function sizePoints(rows: SizeRow[]): SizePoint[] {
	const out: SizePoint[] = [];
	for (const r of rows) {
		const day = dayOf(r.serial);
		if (day === null)
			continue;
		const kinds = { cc: r.cc, generic: r.generic, special: r.special,
		    test: r.test };
		const p = { day, serial: r.serial, kinds, idn: r.idn,
		    total: r.cc + r.generic + r.special + r.test };
		if (out.length > 0 && out[out.length - 1].day === day)
			out[out.length - 1] = p;
		else
			out.push(p);
	}
	return out;
}

/*
 * "1,435 TLDs: 309 ccTLDs, 1,125 gTLDs and 1 special use; 152 are IDNs",
 * leaving out the types with none.
 */
export function sizeText(p: SizePoint): string {
	const parts = KINDS.filter((k) => p.kinds[k] > 0).map((k) =>
	    `${thousands(p.kinds[k])} ${KIND_NAMES[k]}`);
	const list = parts.length < 2 ? parts.join("") :
	    `${parts.slice(0, -1).join(", ")} and ${parts[parts.length - 1]}`;
	return `${thousands(p.total)} TLDs${list === "" ? "" : `: ${list}`}` +
	    `; ${p.idn === 0 ? "none are IDNs" : p.idn === 1 ? "1 is an IDN" :
	    `${thousands(p.idn)} are IDNs`}`;
}

/* At most this many steps are drawn; more are thinned evenly. */
export const MAX_STEPS = 620;

export function thin(points: SizePoint[], max = MAX_STEPS): SizePoint[] {
	if (points.length <= max)
		return points;
	const out: SizePoint[] = [];
	for (let i = 0; i < max - 1; i++)
		out.push(points[Math.floor(i * (points.length - 1) / (max - 1))]);
	out.push(points[points.length - 1]);
	return out;
}

/* A round step for about n gridlines up to max. */
export function niceStep(max: number, n = 4): number {
	const raw = Math.max(max, 1) / n;
	const p = 10 ** Math.floor(Math.log10(raw));
	for (const m of [1, 2, 2.5, 5, 10])
		if (m * p >= raw)
			return m * p;
	return 10 * p;
}

const LEFT = 44, PLOT = 600, RIGHT = 132, TOP = 8, HEIGHT = 180,
    BOTTOM = 20;

/*
 * The chart: the kinds stacked, ccTLDs at the bottom, each step lasting
 * until the next point and the last for one day; each kind named at
 * the right with its latest count; a title on every step for hover.
 */
export function sizeChart(all: SizePoint[]): string {
	if (all.length === 0)
		return "";
	const pts = thin(all);
	const first = pts[0].day, end = pts[pts.length - 1].day + 1;
	const top = Math.max(...pts.map((p) => p.total));
	const step = niceStep(top);
	const ymax = Math.ceil(top / step) * step || step;
	const x = (d: number) => +(LEFT + (d - first) / (end - first) * PLOT)
	    .toFixed(1);
	const y = (v: number) => +(TOP + HEIGHT - v / ymax * HEIGHT).toFixed(1);
	const out: string[] = [];
	for (let v = 0; v <= ymax; v += step) {
		out.push(`<line x1="${LEFT}" x2="${LEFT + PLOT}" y1="${y(v)}" ` +
		    `y2="${y(v)}" class="grid"/>`);
		out.push(`<text x="${LEFT - 4}" y="${y(v) + 3}" class="tick" ` +
		    `text-anchor="end">${thousands(v)}</text>`);
	}
	/* Each kind's band, from the stack below it to its own top. */
	const below = pts.map(() => 0);
	KINDS.forEach((k, ki) => {
		const upper: string[] = [], lower: string[] = [];
		pts.forEach((p, i) => {
			const x0 = x(p.day), x1 = x(pts[i + 1]?.day ?? end);
			const lo = below[i], hi = lo + p.kinds[k];
			upper.push(`${x0},${y(hi)}`, `${x1},${y(hi)}`);
			lower.unshift(`${x1},${y(lo)}`, `${x0},${y(lo)}`);
			below[i] = hi;
		});
		out.push(`<path d="M${[...upper, ...lower].join("L")}Z" ` +
		    `class="s${ki + 1}"><title>${KIND_NAMES[k]}</title></path>`);
	});
	/* The axis: first and last day, and each new year between. */
	const ticks = new Map<number, string>([[first, isoDay(first)]]);
	const y0 = new Date(first * 86400000).getUTCFullYear();
	const y1 = new Date((end - 1) * 86400000).getUTCFullYear();
	const every = Math.max(1, Math.ceil((y1 - y0) / 8));
	for (let yr = y0 + 1; yr <= y1; yr++)
		if ((yr - y0) % every === 0)
			ticks.set(Date.UTC(yr, 0, 1) / 86400000, String(yr));
	if (end - 1 !== first)
		ticks.set(end - 1, isoDay(end - 1));
	const placed: number[] = [];
	for (const [d, label] of [...ticks].sort((a, b) => a[0] - b[0])) {
		/* The last day's label ends where its step does. */
		const tx = d === end - 1 && d !== first ? x(end) : x(d), w = label.length * 6;
		const anchor = d === first ? "start" : d === end - 1 ? "end" :
		    "middle";
		const from = anchor === "start" ? tx : anchor === "end" ? tx - w :
		    tx - w / 2;
		if (placed.some((p) => Math.abs(p - from) < w + 6) &&
		    d !== end - 1)
			continue;
		placed.push(from);
		out.push(`<text x="${tx}" y="${TOP + HEIGHT + 14}" class="tick" ` +
		    `text-anchor="${anchor}">${label}</text>`);
	}
	/*
	 * Names at the right, by their bands, pushed apart to be legible:
	 * every type that the chart shows at all, with its latest count.
	 */
	const last = pts[pts.length - 1];
	const shown = KINDS.filter((k) => all.some((p) => p.kinds[k] > 0));
	let acc = 0;
	const want = KINDS.flatMap((k) => {
		const mid = acc + last.kinds[k] / 2;
		acc += last.kinds[k];
		return shown.includes(k) ? [y(mid) + 4] : [];
	});
	const ly = want.slice();
	for (let i = 1; i < ly.length; i++)
		ly[i] = Math.min(ly[i], ly[i - 1] - 13);
	for (let i = ly.length - 1; i >= 0; i--)
		ly[i] = Math.max(ly[i], TOP + 9 + (ly.length - 1 - i) * 13);
	shown.forEach((k, i) => {
		const lx = LEFT + PLOT + 6;
		out.push(`<rect x="${lx}" y="${ly[i] - 8}" width="8" height="8" ` +
		    `rx="2" class="s${KINDS.indexOf(k) + 1}"/><text x="${lx + 12}" ` +
		    `y="${ly[i]}" ` +
		    `class="name">${thousands(last.kinds[k])} ${KIND_NAMES[k]}` +
		    `</text>`);
	});
	/* Hover: one transparent column per step, saying what it holds. */
	pts.forEach((p, i) => {
		const x0 = x(p.day), x1 = x(pts[i + 1]?.day ?? end);
		out.push(`<rect x="${x0}" y="${TOP}" width="${+(x1 - x0)
		    .toFixed(1)}" height="${HEIGHT}" class="hit"><title>` +
		    `${isoDay(p.day)} (${p.serial}): ${sizeText(p)}</title></rect>`);
	});
	const width = LEFT + PLOT + RIGHT, height = TOP + HEIGHT + BOTTOM;
	return `<svg class="size" viewBox="0 0 ${width} ${height}" ` +
	    `width="${width}" height="${height}" role="img" aria-label="TLDs ` +
	    `in the root by kind, ${isoDay(first)}` +
	    `${end - 1 === first ? "" : ` to ${isoDay(end - 1)}`}; ` +
	    `latest ${sizeText(last)}" xmlns="http://www.w3.org/2000/svg">\n` +
	    `${out.join("\n")}\n</svg>`;
}

/* The categorical colours, light and dark, checked for colour blindness. */
export const SIZE_STYLE = `
svg.size { max-width: 100%; height: auto; display: block; }
svg.size .tick, svg.size .name { font: 10px system-ui, sans-serif;
  fill: var(--dim); }
svg.size .name { fill: var(--fg); }
svg.size .grid { stroke: var(--line); stroke-width: 1; }
svg.size .s1 { fill: var(--s1); } svg.size .s2 { fill: var(--s2); }
svg.size .s3 { fill: var(--s3); } svg.size .s4 { fill: var(--s4); }
svg.size .hit { fill: transparent; }
svg.size .hit:hover { fill: var(--fg); fill-opacity: 0.08; }
`;
