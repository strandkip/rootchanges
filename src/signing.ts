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
 * DNSSEC in the root, day by day: the share of TLDs with a DS, and how
 * many TLDs have a DS of each algorithm and of each digest type, from
 * the numbers in src/stats.ts. A TLD in the middle of an algorithm roll
 * counts under both, so the lines are drawn apart, not stacked.
 */

import { algorithmName, digestName } from "./registry.ts";
import { dayOf, isoDay } from "./coverage.ts";
import { esc, frame, type Frame, gaps, gapSpan, hits, names, span, svg, thin } from "./chart.ts";
import { thousands } from "./summary.ts";

export interface SignRow {
	serial: number;
	tlds: number;
	signed: number;
	algorithms: string;	/* JSON, as stored */
	digests: string;
	keys?: string | null;	/* JSON, the apex DNSKEYs; null until known */
}

export type Mix = Record<number, number>;

export interface SignPoint {
	day: number;
	serial: number;
	tlds: number;
	signed: number;
	algorithms: Mix;
	digests: Mix;
	apex?: boolean;	/* the root was signed: DNSKEYs at its apex */
}

/* A stored mix; anything but an object of counts reads as nothing. */
function mix(json: string): Mix {
	let v: unknown;
	try {
		v = JSON.parse(json);
	} catch {
		return {};
	}
	const out: Mix = {};
	if (typeof v === "object" && v !== null && !Array.isArray(v))
		for (const [k, n] of Object.entries(v))
			if (/^[0-9]+$/.test(k) && Number.isInteger(n) && n > 0)
				out[Number(k)] = n as number;
	return out;
}

/* Whether a row's stored apex keys name any; unknown reads as no. */
function signedApex(json: string | null | undefined): boolean {
	if (json == null)
		return false;
	try {
		const v: unknown = JSON.parse(json);
		return Array.isArray(v) && v.length > 0;
	} catch {
		return false;
	}
}

/* Rows in serial order to points: each day's last, dated ones only. */
export function signPoints(rows: SignRow[]): SignPoint[] {
	const out: SignPoint[] = [];
	for (const r of rows) {
		const day = dayOf(r.serial);
		if (day === null)
			continue;
		const p = { day, serial: r.serial, tlds: r.tlds, signed: r.signed,
		    algorithms: mix(r.algorithms), digests: mix(r.digests),
		    apex: signedApex(r.keys) };
		if (out.length > 0 && out[out.length - 1].day === day)
			out[out.length - 1] = p;
		else
			out.push(p);
	}
	return out;
}

export type Which = "algorithms" | "digests";

/*
 * Each algorithm and digest type keeps its colour whatever else is
 * shown, in the order of the categorical slots; any other is grey.
 */
const SLOTS: Record<Which, number[]> = {
	algorithms: [8, 13, 5, 7, 10, 14, 15, 16],
	digests: [2, 1, 4, 3, 5, 6],
};

export function slotOf(which: Which, n: number): string {
	const i = SLOTS[which].indexOf(n);
	return i < 0 ? "other" : `s${i + 1}`;
}

export function mixName(which: Which, n: number): string {
	return which === "algorithms" ? algorithmName(n) : digestName(n);
}

/* Every algorithm or digest type seen, slotted ones first. */
export function seen(points: SignPoint[], which: Which): number[] {
	const all = new Set<number>();
	for (const p of points)
		for (const k of Object.keys(p[which]))
			all.add(Number(k));
	const rank = (n: number) => {
		const i = SLOTS[which].indexOf(n);
		return i < 0 ? 100 + n : i;
	};
	return [...all].sort((a, b) => rank(a) - rank(b));
}

export function percent(part: number, whole: number): string {
	return whole === 0 ? "0%" : `${(100 * part / whole).toFixed(1)}%`;
}

/* "1,370 of 1,435 TLDs have a DS (95.5%)" */
export function shareText(p: SignPoint): string {
	return `${thousands(p.signed)} of ${thousands(p.tlds)} TLDs ` +
	    `${p.signed === 1 ? "has" : "have"} a DS ` +
	    `(${percent(p.signed, p.tlds)})`;
}

/* "RSASHA256 1,034, ECDSAP256SHA256 320", most first; "none" if none */
export function mixText(p: SignPoint, which: Which): string {
	const e = mixRows(p, which);
	return e.length === 0 ? "none" : e.map((r) =>
	    `${r.name} ${thousands(r.tlds)}`).join(", ");
}

/*
 * A mix as rows, most used first, ties in number order: each number,
 * its name, how many TLDs have a DS of it, and what share of the TLDs
 * with a DS that is.
 */
export function mixRows(p: SignPoint, which: Which):
    { number: number; name: string; tlds: number; share: string }[] {
	return Object.entries(p[which]).map(([k, n]) => [Number(k), n])
	    .sort((a, b) => b[1] - a[1])	/* stable: ties in number order */
	    .map(([k, n]) => ({ number: k, name: mixName(which, k), tlds: n,
	    share: percent(n, p.signed) }));
}

/* The newest share, as a sentence; the mixes go in tables. */
export function signSentence(points: SignPoint[]): string {
	const p = points[points.length - 1];
	return p === undefined ? "Nothing worked out yet." :
	    `In ${p.serial}, ${shareText(p)}.`;
}

/*
 * A step line through the values, each lasting until the next day.
 * Where breaks[i] is set, a gap comes before point i, and the line
 * starts afresh there rather than climbing out of the gap's edge, and
 * the step before it stops where the gap begins, at stops[i].
 */
function stepLine(xs: number[], ys: number[], end: number,
    stops: (number | null)[] = []): string {
	const d: string[] = [];
	xs.forEach((x, i) => {
		d.push(i === 0 || stops[i] != null ? `M${x},${ys[i]}` :
		    `V${ys[i]}`, `H${stops[i + 1] ?? xs[i + 1] ?? end}`);
	});
	return d.join("");
}

/*
 * For each point, where the gap before it begins, if days with no
 * revision come just before it, enough of them to show: a gap narrower
 * than a pixel is not drawn, and breaking the line there would only
 * lose a step's riser.
 */
function breaksOf(pts: SignPoint[], all: SignPoint[], f: Frame):
    (number | null)[] {
	const missing: { from: number; to: number }[] = [];
	all.forEach((p, i) => {
		const g = i > 0 ? gapSpan(f, all[i - 1].day, p.day) : null;
		if (g !== null)
			missing.push({ from: g[0], to: p.day });
	});
	let j = 0;
	return pts.map((p, i) => {
		let stop: number | null = null;
		while (j < missing.length && missing[j].to <= p.day) {
			if (i > 0 && stop === null && missing[j].to > pts[i - 1].day)
				stop = missing[j].from;
			j++;
		}
		return stop;
	});
}

/*
 * The days the DNSSEC charts draw: those whose root was signed, with
 * DNSKEYs at its apex, or had a DS. An unsigned root with no DS has no
 * DNSSEC to show, so its day is a gap like a day with no revision, not
 * a zero; a signed root with no DS is a zero (Joe, 19 December 2026).
 */
function withDS(points: SignPoint[]): SignPoint[] {
	return points.filter((p) => p.signed > 0 || p.apex === true);
}

const NO_DS = "No DNSSEC held";

/* The share of TLDs with a DS, as a percentage. */
export function shareChart(points: SignPoint[]): string {
	const all = withDS(points);
	if (all.length === 0)
		return "";
	const pts = thin(all);
	const f = frame(pts[0].day, pts[pts.length - 1].day, 100, 100, true,
	    all.map((p) => p.day));
	const xs = pts.map((p) => f.x(p.day));
	const ys = pts.map((p) => f.y(p.tlds === 0 ? 0 : 100 * p.signed /
	    p.tlds));
	/* The area is one shape, the gaps blanked over it; the line breaks. */
	const area = stepLine(xs, ys, f.x(f.end));
	f.out.push(`<path d="${area}V${f.y(0)}H${xs[0]}Z" class="s1 area"/>`,
	    `<path d="${stepLine(xs, ys, f.x(f.end), breaksOf(pts, all, f))}" ` +
	    `class="line s1"/>`);
	hits(f, pts.map((p) => p.day), (i) =>
	    `${isoDay(pts[i].day)} (${pts[i].serial}): ${shareText(pts[i])}`);
	gaps(f, all.map((p) => p.day), NO_DS);
	return svg(f, "share", `Share of TLDs with a DS, ${span(f)}; latest ` +
	    `${shareText(pts[pts.length - 1])}`);
}

/*
 * How many TLDs have a DS of each algorithm or digest type, a line
 * each, named at the right with the latest count.
 */
export function mixChart(points: SignPoint[], which: Which): string {
	const all = withDS(points);
	const keys = seen(all, which);
	if (all.length === 0 || keys.length === 0)
		return "";
	const pts = thin(all);
	const last = pts[pts.length - 1];
	const f = frame(pts[0].day, last.day, Math.max(...pts.flatMap((p) =>
	    Object.values(p[which]))), 160, false, all.map((p) => p.day));
	const xs = pts.map((p) => f.x(p.day));
	const breaks = breaksOf(pts, all, f);
	/*
	 * Each line runs from its first TLD to its last, dropping to the
	 * axis after it: drawn along zero before and after, every line lay
	 * on the axis, coloured it, and broke into specks between gaps.
	 */
	for (const k of keys) {
		const vs = pts.map((p) => p[which][k] ?? 0);
		const fi = vs.findIndex((v) => v > 0);
		if (fi < 0)
			continue;
		const li = vs.length - 1 - [...vs].reverse().findIndex((v) => v > 0);
		const end = li + 1 < xs.length ? xs[li + 1] : f.x(f.end);
		f.out.push(`<path d="${stepLine(xs.slice(fi, li + 1),
		    vs.slice(fi, li + 1).map(f.y), end,
		    breaks.slice(fi, li + 1))}${li + 1 < xs.length ?
		    `V${f.y(0)}` : ""}" class="line ${slotOf(which, k)}"><title>` +
		    `${esc(mixName(which, k))}</title></path>`);
	}
	names(f, keys.map((k) => ({ want: f.y(last[which][k] ?? 0) + 4,
	    slot: slotOf(which, k),
	    text: `${thousands(last[which][k] ?? 0)} ${mixName(which, k)}` })));
	hits(f, pts.map((p) => p.day), (i) => `${isoDay(pts[i].day)} ` +
	    `(${pts[i].serial}): ${mixText(pts[i], which)}`);
	gaps(f, all.map((p) => p.day), NO_DS);
	return svg(f, which, `TLDs with a DS of each ` +
	    `${which === "algorithms" ? "algorithm" : "digest type"}, ` +
	    `${span(f)}; latest ${mixText(last, which)}`);
}
