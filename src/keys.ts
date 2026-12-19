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
 * The root's own keys through time: a bar for each apex DNSKEY, from
 * the revision it first appears in to the next revision held without
 * it, split where what it signs changes. KSKs and ZSKs each have their
 * own lanes, a key taking the first lane free when it appears.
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

/* "KSK 20326" */
export function keyName(k: ApexKey): string {
	return `${k.ksk ? "KSK" : "ZSK"} ${k.tag}`;
}

/* "KSK 20326 (RSASHA256, 2048 bits)" */
export function keyText(k: ApexKey): string {
	return `${keyName(k)} (${algorithmName(k.algorithm)}` +
	    `${k.bits === null ? "" : `, ${k.bits} bits`})`;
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
	return `In ${p.serial}, the root's DNSKEY RRset holds ` +
	    `${n === 0 ? "no keys." : `${n} key${n === 1 ? "" : "s"}: ${list}.`}`;
}

const PITCH = 14, BAR = 10, GAP = 12;

/* A key's colour by its role, and its fill by its state. */
function cls(k: ApexKey): string {
	const slot = k.ksk ? "s2" : "s1", st = state(k);
	return st === "signing" ? slot : `${slot} ${st === "published" ?
	    "pale" : "rev"}`;
}

/*
 * The bars: KSK lanes above ZSK lanes, a bar per span, solid while the
 * key signs, pale while it is only published, outlined once revoked.
 */
export function keyChart(points: KeyPoint[]): string {
	const spans = keySpans(points);
	if (spans.length === 0)
		return "";
	/* Each key's whole life, and its lane. */
	const life = new Map<string, { ksk: boolean; from: number; to: number }>();
	for (const s of spans) {
		const l = life.get(s.id);
		if (l === undefined)
			life.set(s.id, { ksk: s.key.ksk, from: s.from.day, to: s.next });
		else
			l.to = s.next;	/* spans come in order */
	}
	const lane = new Map<string, number>();
	const ends = { ksk: [] as number[], zsk: [] as number[] };
	for (const [id, l] of life) {
		const e = l.ksk ? ends.ksk : ends.zsk;
		let i = e.findIndex((end) => end <= l.from);
		if (i < 0)
			i = e.push(0) - 1;
		e[i] = l.to;
		lane.set(id, i);
	}
	const kTop = TOP, zTop = TOP + ends.ksk.length * PITCH +
	    (ends.ksk.length > 0 ? GAP : 0);
	const height = zTop - TOP + ends.zsk.length * PITCH;
	const laneY = (s: { id: string; key: ApexKey }) =>
	    (s.key.ksk ? kTop : zTop) + lane.get(s.id)! * PITCH;
	/*
	 * Only days whose root was signed: an unsigned root has no keys to
	 * show, so its days are gaps, as in the DNSSEC charts, and the chart
	 * starts at the first signed root (Joe, 19 December 2026).
	 */
	const held = points.filter((p) => p.keys.length > 0).map((p) => p.day);
	const f = timeFrame(held[0], held[held.length - 1], height, held);
	for (const [ksk, n, y] of [[true, ends.ksk.length, kTop],
	    [false, ends.zsk.length, zTop]] as [boolean, number, number][])
		if (n > 0)
			f.out.push(`<text x="${LEFT - 4}" y="${y + n * PITCH / 2}" ` +
			    `class="name" text-anchor="end">${ksk ? "KSKs" : "ZSKs"}` +
			    `</text>`);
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
		    `width="${+Math.max(w + 2, 4).toFixed(1)}" height="${PITCH}" ` +
		    `class="hit"/></g>`);
	}
	gaps(f, held, "No DNSSEC held");
	names(f, spans.filter((s) => s.current).map((s) => ({
	    want: laneY(s) + BAR - 1, slot: cls(s.key),
	    text: `${keyName(s.key)} ${state(s.key)}` })));
	return svg(f, "keys", `The root's DNSKEYs, ${span(f)}; ` +
	    keySentence(points).replace(/^In [0-9]+, /, "now "));
}
