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
 * The servers to ask for the root zone, and the order to ask them in.
 *
 * ICANN's transfer servers are there for this, and every root server
 * may answer too, by IPv4 and IPv6. Each address's last success and
 * last failure are remembered. Those that worked are asked first, in a
 * random order, so that over time the small burden of our queries is
 * spread across all of them rather than falling on the same few; those
 * that failed are left alone for a day before being tried again, so
 * that one that starts working is noticed without asking it every
 * fifteen minutes (Joe, 19 December 2026).
 *
 * E and F are listed though they are not expected to answer: their
 * addresses are on Cloudflare's edge, which a Worker cannot reach,
 * because Cloudflare provides additional infrastructure that supports
 * them. E is run by NASA, F by ISC. If that changes, the daily retry
 * will notice.
 */

export interface Server {
	address: string;
	name: string;
	operator: string;
}

/* Root server addresses from the root hints, root zone 2026111201. */
const ROOTS: [string, string, string, string][] = [
	["a", "Verisign", "198.41.0.4", "2001:503:ba3e::2:30"],
	["b", "USC-ISI", "170.247.170.2", "2801:1b8:10::b"],
	["c", "Cogent", "192.33.4.12", "2001:500:2::c"],
	["d", "University of Maryland", "199.7.91.13", "2001:500:2d::d"],
	["e", "NASA", "192.203.230.10", "2001:500:a8::e"],
	["f", "ISC", "192.5.5.241", "2001:500:2f::f"],
	["g", "DISA", "192.112.36.4", "2001:500:12::d0d"],
	["h", "US Army Research Lab", "198.97.190.53", "2001:500:1::53"],
	["i", "Netnod", "192.36.148.17", "2001:7fe::53"],
	["j", "Verisign", "192.58.128.30", "2001:503:c27::2:30"],
	["k", "RIPE NCC", "193.0.14.129", "2001:7fd::1"],
	["l", "ICANN", "199.7.83.42", "2001:500:9f::42"],
	["m", "WIDE", "202.12.27.33", "2001:dc3::35"],
];

export const SERVERS: Server[] = [
	{ address: "192.0.32.132", name: "lax.xfr.dns.icann.org",
	    operator: "ICANN" },
	{ address: "2620:0:2d0:202::132", name: "lax.xfr.dns.icann.org",
	    operator: "ICANN" },
	{ address: "192.0.47.132", name: "iad.xfr.dns.icann.org",
	    operator: "ICANN" },
	{ address: "2620:0:2830:202::132", name: "iad.xfr.dns.icann.org",
	    operator: "ICANN" },
	...ROOTS.flatMap(([l, op, v4, v6]) => [
		{ address: v4, name: `${l}.root-servers.net`, operator: op },
		{ address: v6, name: `${l}.root-servers.net`, operator: op },
	]),
];

/* What is remembered about an address. Times in milliseconds. */
export interface History {
	lastOk?: number;
	lastFail?: number;
	lastError?: string;
	lastSerial?: number;
}

export const RETRY_AFTER_MS = 24 * 3600 * 1000;

type Standing = "good" | "untried" | "due" | "resting";

export function standing(h: History | undefined, now: number): Standing {
	if (h === undefined || (h.lastOk === undefined &&
	    h.lastFail === undefined))
		return "untried";
	if (h.lastFail === undefined ||
	    (h.lastOk !== undefined && h.lastOk > h.lastFail))
		return "good";
	return now - h.lastFail >= RETRY_AFTER_MS ? "due" : "resting";
}

/* A number in [0, 1), as from Math.random; the tests pass their own. */
export type Random = () => number;

/* A copy of xs in random order (Fisher and Yates). */
export function shuffle<T>(xs: T[], random: Random): T[] {
	const out = xs.slice();
	for (let i = out.length - 1; i > 0; i--) {
		const j = Math.floor(random() * (i + 1));
		[out[i], out[j]] = [out[j], out[i]];
	}
	return out;
}

/*
 * Every server, in the order to ask them: those that worked; then
 * those never tried; then failures due a retry; each of those in a
 * random order. Last come failures still resting, the longest-failed
 * first, which are asked only when nothing else is left.
 */
export function ordered(servers: Server[], hist: Map<string, History>,
    now: number, random: Random = Math.random): Server[] {
	const st = (s: Server) => standing(hist.get(s.address), now);
	const of = (k: Standing) => servers.filter((s) => st(s) === k);
	const failed = (s: Server) => hist.get(s.address)?.lastFail ?? 0;
	return [
		...shuffle(of("good"), random),
		...shuffle(of("untried"), random),
		...shuffle(of("due"), random),
		...of("resting").sort((a, b) => failed(a) - failed(b)),
	];
}

/*
 * The servers to ask for the SOA in one poll: up to n that have worked
 * or are untried, each from a different operator where possible, and
 * one more that is untried or due a retry, so that every address is
 * tried in time. Resting failures are asked only if nothing else is.
 */
export function pollSet(servers: Server[], hist: Map<string, History>,
    now: number, n: number, random: Random = Math.random): Server[] {
	const all = ordered(servers, hist, now, random);
	const st = (s: Server) => standing(hist.get(s.address), now);
	const usable = all.filter((s) => st(s) === "good");
	const pick: Server[] = [];
	const ops = new Set<string>();
	for (const s of usable)
		if (pick.length < n && !ops.has(s.operator)) {
			pick.push(s);
			ops.add(s.operator);
		}
	for (const s of usable)
		if (pick.length < n && !pick.includes(s))
			pick.push(s);
	const probes = all.filter((s) => !pick.includes(s) &&
	    (st(s) === "untried" || st(s) === "due"));
	if (pick.length === 0) {
		for (const s of probes)
			if (pick.length < n && !ops.has(s.operator)) {
				pick.push(s);
				ops.add(s.operator);
			}
	} else if (probes.length > 0)
		pick.push(probes[0]);
	if (pick.length === 0)
		pick.push(...all.slice(0, n));
	return pick;
}
