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
 * last failure are remembered. Those that worked last are asked first;
 * those that failed are left alone for a day before being tried again,
 * so that one that starts working is noticed without asking it every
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

/*
 * Every server, in the order to ask them: those that worked, the most
 * recent first; then those never tried; then failures due a retry, the
 * longest-failed first; then failures still resting, which are asked
 * only when nothing else is left.
 */
export function ordered(servers: Server[], hist: Map<string, History>,
    now: number): Server[] {
	const rank = { good: 0, untried: 1, due: 2, resting: 3 };
	return servers.map((s, i) => ({ s, i, h: hist.get(s.address),
	    st: standing(hist.get(s.address), now) }))
	    .sort((a, b) => {
		if (a.st !== b.st)
			return rank[a.st] - rank[b.st];
		if (a.st === "good")
			return (b.h?.lastOk ?? 0) - (a.h?.lastOk ?? 0);
		if (a.st === "due" || a.st === "resting")
			return (a.h?.lastFail ?? 0) - (b.h?.lastFail ?? 0);
		return a.i - b.i;
	    }).map((x) => x.s);
}

/*
 * The servers to ask for the SOA in one poll: up to n that have worked
 * or are untried, each from a different operator where possible, and
 * one more that is untried or due a retry, so that every address is
 * tried in time. Resting failures are asked only if nothing else is.
 */
export function pollSet(servers: Server[], hist: Map<string, History>,
    now: number, n: number): Server[] {
	const all = ordered(servers, hist, now);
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
