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
import { esc, frame, gaps, hits, MAX_STEPS, names, SMALL_STEPS, span, svg, thin }
    from "./chart.ts";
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

/*
 * The chart: the types stacked, ccTLDs at the bottom, each step lasting
 * until the next point and the last for one day; each type that appears
 * at all named at the right with its latest count; a title on every
 * step for hover.
 */
export function sizeChart(all: SizePoint[], small = false): string {
	if (all.length === 0)
		return "";
	const pts = thin(all, small ? SMALL_STEPS : MAX_STEPS);
	const last = pts[pts.length - 1];
	const f = frame(pts[0].day, last.day,
	    Math.max(...pts.map((p) => p.total)), 180, false,
	    all.map((p) => p.day));
	const { x, y } = f;
	/* Each type's band, from the stack below it to its own top. */
	const below = pts.map(() => 0);
	KINDS.forEach((k, ki) => {
		const upper: string[] = [], lower: string[] = [];
		pts.forEach((p, i) => {
			const x0 = x(p.day), x1 = x(pts[i + 1]?.day ?? f.end);
			const lo = below[i], hi = lo + p.kinds[k];
			upper.push(`${x0},${y(hi)}`, `${x1},${y(hi)}`);
			lower.unshift(`${x1},${y(lo)}`, `${x0},${y(lo)}`);
			below[i] = hi;
		});
		f.out.push(`<path d="M${[...upper, ...lower].join("L")}Z" ` +
		    `class="s${ki + 1}"><title>${KIND_NAMES[k]}</title></path>`);
	});
	let acc = 0;
	names(f, KINDS.flatMap((k, ki) => {
		const mid = acc + last.kinds[k] / 2;
		acc += last.kinds[k];
		return all.some((p) => p.kinds[k] > 0) ? [{ want: y(mid) + 4,
		    slot: `s${ki + 1}`,
		    text: `${thousands(last.kinds[k])} ${KIND_NAMES[k]}` }] : [];
	}));
	if (!small)
		hits(f, pts.map((p) => p.day), (i) =>
		    `${isoDay(pts[i].day)} (${pts[i].serial}): ${sizeText(pts[i])}`);
	gaps(f, all.map((p) => p.day));
	return svg(f, "size", `TLDs in the root zone by type, ${span(f)}; ` +
	    `latest ${sizeText(last)}`);
}

/*
 * The newest revision's TLDs by type, as one bar, each type's share of
 * it in its own colour and named below, for the front page and /today.
 */
export function typeBar(p: SizePoint | undefined): string {
	if (p === undefined || p.total === 0)
		return "";
	const W = 816, H = 18, ROW = 16, out: string[] = [];
	let x = 0, lx = 0, ly = H + 18;
	KINDS.forEach((k, ki) => {
		const n = p.kinds[k];
		if (n === 0)
			return;
		const w = n / p.total * W;
		const text = `${thousands(n)} ${KIND_NAMES[k]}`;
		/*
		 * About 7px a character at 10px; a name that would run past
		 * the edge starts a row of its own.
		 */
		const lw = 12 + 7 * text.length + 18;
		if (lx > 0 && lx + lw > W) {
			lx = 0;
			ly += ROW;
		}
		/* A 2px gap of the page's background between the types. */
		out.push(`<rect x="${+x.toFixed(1)}" y="0" width="${+Math.max(w -
		    2, 1).toFixed(1)}" height="${H}" rx="2" class="s${ki + 1}">` +
		    `<title>${esc(text)}</title></rect>`,
		    `<rect x="${lx}" y="${ly - 8}" width="8" height="8" rx="2" ` +
		    `class="s${ki + 1}"/><text x="${lx + 12}" y="${ly}" ` +
		    `class="name">${esc(text)}</text>`);
		x += w;
		lx += lw;
	});
	return `<svg class="chart types" viewBox="0 0 ${W} ${ly + 6}" ` +
	    `width="${W}" height="${ly + 6}" role="img" aria-label="` +
	    `${esc(`TLDs in ${p.serial} by type: ${sizeText(p)}`)}" ` +
	    `xmlns="http://www.w3.org/2000/svg">\n${out.join("\n")}\n</svg>`;
}
