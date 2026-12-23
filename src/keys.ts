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
 * The root's own keys through time: each apex DNSKEY's runs, from the
 * revision it first appears in to the next revision held without it,
 * split where what it signs changes, for the table at /keys; and a
 * chart of the KSKs alone, a row each.
 */

import { algorithmName } from "./registry.ts";
import { dayOf, isoDay } from "./coverage.ts";
import { esc, gaps, LEFT, names, span, svg, TOP, timeFrame } from "./chart.ts";
import type { ApexKey } from "./stats.ts";

export interface KeyRow {
	serial: number;
	keys: string | null;	/* JSON, as stored; null until worked out */
}

export interface KeyPoint {
	day: number;
	serial: number;
	keys: ApexKey[];
}

/* The same key across revisions, revoked or not. */
const idOf = (k: ApexKey) => `${k.ksk ? "K" : "Z"}${k.algorithm}-${k.tag}`;

const isKey = (k: unknown): k is ApexKey => {
	if (typeof k !== "object" || k === null)
		return false;
	const o = k as Record<string, unknown>;
	const int = (v: unknown) => Number.isInteger(v) && (v as number) >= 0;
	return int(o.tag) && (o.tag as number) < 65536 && int(o.algorithm) &&
	    (o.algorithm as number) < 256 && (o.bits === null || int(o.bits)) &&
	    typeof o.ksk === "boolean" && typeof o.revoked === "boolean" &&
	    typeof o.signsKeys === "boolean" && typeof o.signsZone === "boolean";
};

/*
 * Rows in serial order to points: dated ones only, each revision its
 * own, since keys change within a day. A row not worked out yet, or
 * whose keys cannot be read, is left out.
 */
export function keyPoints(rows: KeyRow[]): KeyPoint[] {
	const out: KeyPoint[] = [];
	for (const r of rows) {
		const day = dayOf(r.serial);
		if (day === null || r.keys === null)
			continue;
		let v: unknown;
		try {
			v = JSON.parse(r.keys);
		} catch {
			continue;
		}
		if (!Array.isArray(v) || !v.every(isKey))
			continue;
		/* A key twice over, revoked and not, counts once: as the first
		 * listed, which apexKeys makes the unrevoked. */
		const ids = new Set<string>();
		const keys: ApexKey[] = [];
		for (const k of v as ApexKey[])
			if (!ids.has(idOf(k))) {
				ids.add(idOf(k));
				keys.push({ tag: k.tag, ksk: k.ksk, revoked: k.revoked,
				    algorithm: k.algorithm, bits: k.bits,
				    signsKeys: k.signsKeys, signsZone: k.signsZone });
			}
		out.push({ day, serial: r.serial, keys });
	}
	return out;
}

/*
 * The root's KSKs by the names IANA gives them, the year each was made
 * (Joe, 20 December 2026), by algorithm and tag. They are the keys of
 * ROOT_ANCHORS in dnssec.ts.
 */
const KSK_NAMES = new Map([["8-19036", "KSK-2010"], ["8-20326", "KSK-2017"],
    ["8-38696", "KSK-2024"]]);

function kskName(k: ApexKey): string | undefined {
	return k.ksk ? KSK_NAMES.get(`${k.algorithm}-${k.tag}`) : undefined;
}

/* IANA's name for a KSK of the root zone, by algorithm and tag, or null. */
export function kskNameOf(algorithm: number, tag: number): string | null {
	return KSK_NAMES.get(`${algorithm}-${tag}`) ?? null;
}

/* "KSK-2017", or "KSK 12345" for a KSK IANA has not named, or "ZSK 8763" */
export function keyName(k: ApexKey): string {
	return kskName(k) ?? `${k.ksk ? "KSK" : "ZSK"} ${k.tag}`;
}

/* "KSK-2017 (20326, RSASHA256, 2048 bits)", or "ZSK 8763 (RSASHA256, …)" */
export function keyText(k: ApexKey): string {
	return `${keyName(k)} (${kskName(k) === undefined ? "" : `${k.tag}, `}` +
	    `${algorithmName(k.algorithm)}` +
	    `${k.bits === null ? "" : `, ${k.bits} bits`})`;
}

/* Which tag each named KSK in these revisions has, in a sentence, or "". */
export function kskLegend(points: KeyPoint[]): string {
	const seen = new Map<string, number>();
	for (const p of points)
		for (const k of p.keys) {
			const n = kskName(k);
			if (n !== undefined)
				seen.set(n, k.tag);
		}
	const l = [...seen].sort().map(([n, tag]) => `${n} has key tag ${tag}`);
	if (l.length === 0)
		return "";
	return "The root zone's KSKs are named, as IANA names them, by the year " +
	    "each was made: " + (l.length < 2 ? l[0] : `${l.slice(0, -1)
	    .join(", ")} and ${l[l.length - 1]}`) + ".";
}

/* What a key does in a revision. */
export function doing(k: ApexKey): string {
	if (k.revoked)
		return "revoked";
	if (k.signsKeys && k.signsZone)
		return "signing the DNSKEY RRset and the zone";
	if (k.signsKeys)
		return "signing the DNSKEY RRset";
	if (k.signsZone)
		return "signing the zone";
	return "published, not signing";
}

type State = "signing" | "published" | "revoked";

function state(k: ApexKey): State {
	return k.revoked ? "revoked" : k.signsKeys || k.signsZone ? "signing" :
	    "published";
}

export interface KeySpan {
	id: string;
	key: ApexKey;		/* as in the span's first revision */
	doing: string;
	from: KeyPoint;		/* the first revision in the span */
	to: KeyPoint;		/* and the last */
	next: number;		/* the day the bar ends: the next revision's */
	current: boolean;	/* in the newest revision */
}

/* Each key's runs of revisions doing the same thing, in order of start. */
export function keySpans(points: KeyPoint[]): KeySpan[] {
	const done: KeySpan[] = [];
	const open = new Map<string, KeySpan>();
	for (const p of points) {
		const here = new Set<string>();
		for (const k of p.keys) {
			const id = idOf(k);
			here.add(id);
			const s = open.get(id);
			if (s !== undefined && s.doing === doing(k)) {
				s.to = p;
				continue;
			}
			if (s !== undefined) {
				s.next = p.day;
				done.push(s);
			}
			open.set(id, { id, key: k, doing: doing(k), from: p, to: p,
			    next: p.day, current: false });
		}
		for (const [id, s] of open)
			if (!here.has(id)) {
				s.next = p.day;
				done.push(s);
				open.delete(id);
			}
	}
	const last = points[points.length - 1];
	for (const s of open.values()) {
		s.next = last.day + 1;
		s.current = true;
		done.push(s);
	}
	return done.sort((a, b) => a.from.serial - b.from.serial ||
	    Number(b.key.ksk) - Number(a.key.ksk) || a.key.tag - b.key.tag);
}

/* KSKs before ZSKs, then by tag. */
const order = (a: ApexKey, b: ApexKey) => Number(b.ksk) - Number(a.ksk) ||
    a.tag - b.tag || Number(a.revoked) - Number(b.revoked);

/* The newest revision's keys, in words. */
export function keySentence(points: KeyPoint[]): string {
	const p = points[points.length - 1];
	if (p === undefined)
		return "Nothing worked out yet.";
	const ks = p.keys.slice().sort(order).map((k) =>
	    `${keyText(k)}, ${doing(k)}`);
	const n = ks.length;
	const list = n < 2 ? ks.join("") :
	    `${ks.slice(0, -1).join("; ")}; and ${ks[n - 1]}`;
	return `In ${p.serial}, the root zone's DNSKEY RRset holds ` +
	    `${n === 0 ? "no keys." : `${n} key${n === 1 ? "" : "s"}: ${list}.`}`;
}

/*
 * The revisions on the newest's day and the days - 1 days before it:
 * days calendar days in all.
 */
export function lastDays(points: KeyPoint[], days: number): KeyPoint[] {
	const last = points[points.length - 1];
	return last === undefined ? [] : points.filter((p) =>
	    p.day > last.day - days);
}

/* The first day of that window, held or not, for keyChart's from. */
export function firstOfLast(points: KeyPoint[], days: number):
    number | undefined {
	const last = points[points.length - 1];
	return last === undefined ? undefined : last.day - days + 1;
}

/* How far back /history's ZSK chart goes: a year, four or five rolls. */
export const ZSK_HISTORY_DAYS = 365;

/* A lane: a line for keys' names, then their bars. */
const LABEL = 12, BAR = 10, PITCH = LABEL + BAR + 4;

/* A key's colour by its role, and its fill by its state. */
function cls(k: ApexKey): string {
	const slot = k.ksk ? "s2" : "s1", st = state(k);
	return st === "signing" ? slot : `${slot} ${st === "published" ?
	    "pale" : "rev"}`;
}

/*
 * The bars: a lane per KSK, a bar per span, solid while the key signs,
 * pale while it is only published, outlined once revoked. ZSKs are left
 * out: rolled every quarter, some sixty of them would be slivers too
 * narrow to name; the table at /keys has them all (Joe, 20 December
 * 2026). With ksk false, the same for ZSKs, for a feed post's picture
 * of the last six months (decision 0015).
 */
export function keyChart(all: KeyPoint[], ksk = true, from?: number,
    history: KeyPoint[] = all): string {
	const points = all.map((p) => ({ ...p, keys: p.keys.filter((k) =>
	    k.ksk === ksk) }));
	const spans = keySpans(points);
	if (spans.length === 0)
		return "";
	/*
	 * A lane for each key, in order of its first appearance, never
	 * reused: the root's KSKs roll every few years, so the chart grows
	 * a row each time, and no row ever holds two keys (Joe, 20 December
	 * 2026).
	 */
	/*
	 * First appearance is taken from history, the points before the
	 * window included, so that keys already there when a window starts
	 * keep their real order: the outgoing key above the incoming one,
	 * not whichever has the lower tag (Joe, 23 December 2026). Keys
	 * first seen in the same revision go by tag.
	 */
	const first = new Map<string, number>();
	history.forEach((p, i) => {
		for (const k of p.keys)
			if (k.ksk === ksk && !first.has(idOf(k)))
				first.set(idOf(k), i);
	});
	const ids: string[] = [];
	for (const s of spans)
		if (!ids.includes(s.id))
			ids.push(s.id);	/* spans come in order */
	const at = (id: string) => first.get(id) ?? Infinity;
	ids.sort((a, b) => at(a) - at(b));	/* stable: ties keep span order */
	const lane = new Map(ids.map((id, i) => [id, i]));
	const height = lane.size * PITCH;
	const laneY = (s: { id: string }) => TOP + lane.get(s.id)! * PITCH +
	    LABEL;
	/*
	 * Only days whose root was signed: an unsigned root has no keys to
	 * show, so its days are gaps, as in the DNSSEC charts, and the chart
	 * starts at the first signed root (Joe, 19 December 2026).
	 */
	const held = all.filter((p) => p.keys.length > 0).map((p) => p.day);
	/*
	 * Given from, the chart starts there, held or not, the days before
	 * the first held drawn as a gap (Joe, 23 December 2026): a window of
	 * a year reads as a year, however little of it the archive holds.
	 * The axis is never broken there. A from on or after the first day
	 * held has no effect, by design: the chart always shows every point
	 * it is given, so from can only widen it, never cut it.
	 */
	const start = from !== undefined && from < held[0] ? from : held[0];
	const f = timeFrame(start, held[held.length - 1], height, held);
	f.out.push(`<text x="${LEFT - 4}" y="${TOP + height / 2}" ` +
	    `class="name" text-anchor="end">${ksk ? "KSKs" : "ZSKs"}</text>`);
	for (const s of spans) {
		const y = laneY(s);
		const x0 = f.x(s.from.day), x1 = f.x(s.next);
		/* A gap where the same key's next bar starts. */
		const joined = spans.some((t) => t.id === s.id &&
		    t.from.serial > s.to.serial && t.from.day === s.next);
		const w = Math.max(x1 - x0 - (joined ? 2 : 0), 1.5);
		f.out.push(`<g><title>${esc(`${keyText(s.key)}, ${s.doing}: ` +
		    `${isoDay(s.from.day)} (${s.from.serial}) to ` +
		    `${isoDay(s.to.day)} (${s.to.serial})`)}</title>` +
		    `<rect x="${x0}" y="${y}" width="${+w.toFixed(1)}" ` +
		    `height="${BAR}" rx="2" class="${cls(s.key)}"/>` +
		    `<rect x="${+(x0 - 1).toFixed(1)}" y="${y - 2}" ` +
		    `width="${+Math.max(w + 2, 4).toFixed(1)}" height="${BAR + 4}" ` +
		    `class="hit"/></g>`);
	}
	gaps(f, start < held[0] ? [start - 1, ...held] : held,
	    "No DNSSEC held");
	/*
	 * Each key's name above the start of its first bar, or, where it
	 * would run off the plot (about 6 units a character), ending at the
	 * plot's right-hand edge.
	 */
	const named = new Set<string>();
	for (const s of spans) {
		if (named.has(s.id))
			continue;
		named.add(s.id);
		const text = esc(keyName(s.key));
		const x0 = f.x(s.from.day), right = f.x(f.end);
		const y = laneY(s) - 3;
		f.out.push(right - x0 >= text.length * 6 ? `<text x="${x0}" ` +
		    `y="${y}" class="name">${text}</text>` : `<text x="${right}" ` +
		    `y="${y}" class="name" text-anchor="end">${text}</text>`);
	}
	names(f, spans.filter((s) => s.current).map((s) => ({
	    want: laneY(s) + BAR - 1, slot: cls(s.key),
	    text: `${keyName(s.key)} ${state(s.key)}` })));
	const now = points[points.length - 1].keys.slice().sort(order)
	    .map((k) => `${keyName(k)}, ${doing(k)}`);
	return svg(f, "keys", `The root zone's ${ksk ? "KSKs" : "ZSKs"}, ` +
	    `${span(f)}; ` +
	    (now.length === 0 ? "now none" : `now ${now.join("; ")}`));
}
