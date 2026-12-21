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
 * The root's name servers, their addresses, and who originates each
 * address (decision 0011, Joe, 20 December 2026). Addresses come from
 * the newest revision's glue ("root zone glue") and from looking each
 * name server up in the DNS ("dns"), since the two can differ. Each
 * address in either is then looked up with Team Cymru and, given a
 * token, Cloudflare Radar, and each answer is kept with its source.
 * Every fact keeps when it was first and last seen; a back-fill of
 * older revisions is for later.
 */

import { type Kept, loadZone } from "./derive.ts";
import { nameText } from "./name.ts";
import { ipv6, rdataText } from "./present.ts";
import { batched, type Step } from "./work.ts";

const A = 1, NS = 2, AAAA = 28, TXT = 16;
const DAY = 86_400_000;

/* How many of each kind of lookup one scheduled run makes at most. */
export const LOOKUP_BATCH = 50;

/*
 * A revision we fetch has its name servers looked up straight after,
 * up to this many names a run, this many at once (Joe, 21 December
 * 2026): about 4,000 names take some thirty runs. Each name is two
 * queries and a write, which keeps a run well inside its subrequests.
 */
export const REVISION_LOOKUPS = 150;
export const LOOKUPS_AT_ONCE = 10;

export const GLUE = "root zone glue";
export const DNS = "dns";
export const CYMRU = "Team Cymru";
export const RADAR = "Cloudflare Radar";

export interface Mapping {
	prefix: string;
	asn: number;
}

export interface NsStore {
	/* The newest revision shown, unless its name servers are recorded. */
	unrecordedNewest(): Promise<Kept | null>;
	read(object: string): Promise<Uint8Array | null>;
	/*
	 * The names and glue of a revision; names it lacks drop out. With
	 * queue, each name is also due to be looked up for the revision.
	 */
	recordGlue(serial: number, at: number, names: string[],
	    glue: [string, string][], queue?: boolean): Promise<void>;
	/* Names due to be looked up for a revision, newest revision first. */
	revisionNamesDue(limit: number):
	    Promise<{ serial: number; name: string }[]>;
	/* Names not looked up in the DNS since before. */
	namesDue(before: number, limit: number): Promise<string[]>;
	/*
	 * answered: both queries had an answer, NOERROR or NXDOMAIN. With
	 * serial, the lookup was for that revision, and is no longer due.
	 */
	recordDns(name: string, at: number, addresses: string[],
	    detail: string, answered: boolean, serial?: number): Promise<void>;
	/* Addresses current in either provenance, not asked of source since before. */
	addressesDue(source: string, before: number, limit: number):
	    Promise<string[]>;
	recordOrigins(address: string, source: string, at: number,
	    mappings: Mapping[]): Promise<void>;
}

/* One DNS answer, as a DoH JSON resolver gives it. */
export interface Answer {
	status: number;		/* the RCODE */
	ad: boolean;
	records: { type: number; data: string }[];
}

export interface Lookup {
	/* What the resolver is called, for provenance. */
	resolver: string;
	query(name: string, type: number): Promise<Answer>;
	/* null when there is no Radar token. */
	radar: ((address: string) => Promise<Mapping[]>) | null;
}

/* An address in the one form kept: IPv4 dotted, IPv6 as RFC 5952. */
export function addressText(b: Uint8Array): string {
	return b.length === 4 ? Array.from(b).join(".") : ipv6(b);
}

/* An address's bytes, or null if text is not an IPv4 or IPv6 address. */
export function parseAddress(text: string): Uint8Array | null {
	const v4 = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(text);
	if (v4 !== null) {
		const b = v4.slice(1).map(Number);
		return b.every((x) => x <= 255) ? new Uint8Array(b) : null;
	}
	/* A dotted IPv4 tail (RFC 4291 section 2.2) becomes two groups. */
	const tail4 = /^(.*:)(\d{1,3}(?:\.\d{1,3}){3})$/.exec(text);
	if (tail4 !== null) {
		const q = parseAddress(tail4[2]);
		if (q === null || tail4[1].endsWith(":::"))
			return null;
		const w = (i: number) => ((q[i] << 8) | q[i + 1]).toString(16);
		text = `${tail4[1]}${w(0)}:${w(2)}`;
	}
	if (!/^[0-9a-fA-F:]+$/.test(text) || text.split("::").length > 2)
		return null;
	const [head, tail] = text.includes("::") ? text.split("::") :
	    [text, null];
	const groups = (s: string) => s === "" ? [] : s.split(":");
	const h = groups(head), t = tail === null ? [] : groups(tail);
	if (tail === null ? h.length !== 8 : h.length + t.length > 7)
		return null;
	const all = [...h, ...Array(8 - h.length - t.length).fill("0"), ...t];
	if (!all.every((g) => /^[0-9a-fA-F]{1,4}$/.test(g)))
		return null;
	const b = new Uint8Array(16);
	all.forEach((g, i) => {
		const v = parseInt(g, 16);
		b[2 * i] = v >> 8;
		b[2 * i + 1] = v & 255;
	});
	return b;
}

/* Where Team Cymru's DNS answers for an address. */
export function cymruName(b: Uint8Array): string {
	if (b.length === 4)
		return `${[...b].reverse().join(".")}.origin.asn.cymru.com`;
	const nibbles: string[] = [];
	for (const x of b)
		nibbles.push((x >> 4).toString(16), (x & 15).toString(16));
	return `${nibbles.reverse().join(".")}.origin6.asn.cymru.com`;
}

/*
 * Team Cymru's answer, "ASN [ASN...] | PREFIX | CC | REGISTRY | DATE",
 * as mappings: one for each AS, when a prefix has more than one origin.
 */
export function cymruMappings(txt: string): Mapping[] {
	const f = txt.replace(/^"|"$/g, "").split("|").map((s) => s.trim());
	if (f.length < 2 || parseAddress(f[1].split("/")[0]) === null ||
	    !/^\d+(?: \d+)*$/.test(f[0]))
		return [];
	return f[0].split(" ").map((asn) => ({ prefix: f[1], asn: Number(asn) }));
}

/* The name servers a revision names, and their glue, from its records. */
export function nameServers(kind: string, bytes: Uint8Array):
    { names: string[]; glue: [string, string][] } {
	const rrs = loadZone(kind, bytes);
	const names = new Set<string>();
	for (const rr of rrs)
		if (rr.type === NS)
			names.add(rdataText(NS, rr.rdata).replace(/\.$/, "")
			    .toLowerCase());
	const glue = new Map<string, [string, string]>();
	for (const rr of rrs) {
		if ((rr.type !== A || rr.rdata.length !== 4) &&
		    (rr.type !== AAAA || rr.rdata.length !== 16))
			continue;
		const name = nameText(rr.owner).replace(/\.$/, "").toLowerCase();
		if (!names.has(name))
			continue;
		const address = addressText(rr.rdata);
		glue.set(`${name} ${address}`, [name, address]);
	}
	return { names: [...names].sort(), glue: [...glue.values()] };
}

/* Records the newest revision's name servers and glue, once. */
export function glueStep(store: NsStore, now: number): Step {
	return batched(async () => {
		const k = await store.unrecordedNewest();
		return k === null ? [] : [k];
	}, async (k) => {
		const b = await store.read(k.object);
		if (b === null)
			return;
		/*
		 * A revision that cannot be read throws, and is left unrecorded
		 * for the next run, rather than recorded with no name servers.
		 */
		const ns = nameServers(k.kind, b);
		/*
		 * Only our own fetches are looked up for: the DNS today says
		 * nothing of a revision from an archive.
		 */
		await store.recordGlue(k.serial, now, ns.names, ns.glue,
		    k.origin === "rootchanges");
	});
}

/* Looks one name up, A and AAAA, and records what the DNS gave. */
async function lookUp(store: NsStore, net: Lookup, now: number,
    name: string, serial?: number): Promise<void> {
	const found: string[] = [];
	const notes: string[] = [];
	let answered = true;
	for (const type of [A, AAAA]) {
		let a: Answer;
		try {
			a = await net.query(name, type);
		} catch {
			notes.push(`${type === A ? "A" : "AAAA"} failed`);
			answered = false;
			continue;
		}
		if (a.status !== 0 && a.status !== 3)
			answered = false;
		notes.push(`${type === A ? "A" : "AAAA"} ${a.status === 0 ?
		    (a.ad ? "validated" : "not validated") : `rcode ${a.status}`}`);
		for (const r of a.records) {
			const b = r.type === type ? parseAddress(r.data) : null;
			if (b !== null && b.length === (type === A ? 4 : 16))
				found.push(addressText(b));
		}
	}
	await store.recordDns(name, now, [...new Set(found)],
	    `from ${net.resolver}: ${notes.join(", ")}`, answered, serial);
}

/* Looks name servers up in the DNS, each at most once a day. */
export function dnsStep(store: NsStore, net: Lookup, now: number,
    limit = LOOKUP_BATCH): Step {
	return batched(() => store.namesDue(now - DAY, limit),
	    (name) => lookUp(store, net, now, name));
}

/*
 * Looks up the name servers of revisions we fetched, several at once,
 * before the run's other work, and none begun at or after until. Each
 * lookup records its own time, so that a revision's lookups say when
 * each was made. Returns how many were done.
 */
export async function revisionLookups(store: NsStore, net: Lookup,
    until: number, { limit = REVISION_LOOKUPS, atOnce = LOOKUPS_AT_ONCE,
    now = () => Date.now() }: { limit?: number; atOnce?: number;
    now?: () => number } = {}): Promise<number> {
	if (now() >= until)
		return 0;
	const due = await store.revisionNamesDue(limit);
	let done = 0;
	for (let i = 0; i < due.length && now() < until; i += atOnce) {
		const chunk = due.slice(i, i + atOnce);
		const results = await Promise.allSettled(chunk.map((d) =>
		    lookUp(store, net, now(), d.name, d.serial)));
		done += results.filter((r) => r.status === "fulfilled").length;
	}
	return done;
}

/* Asks Team Cymru who originates each address, at most once a day. */
export function cymruStep(store: NsStore, net: Lookup, now: number,
    limit = LOOKUP_BATCH): Step {
	return batched(() => store.addressesDue(CYMRU, now - DAY, limit),
	    async (address) => {
		const b = parseAddress(address);
		if (b === null)
			return;
		/* A failure counts as asked, so that it waits a day too. */
		const a = await net.query(cymruName(b), TXT).catch(() => null);
		const m = a === null ? [] : a.records.filter((r) => r.type === TXT)
		    .flatMap((r) => cymruMappings(r.data));
		await store.recordOrigins(address, CYMRU, now, m);
	});
}

/* Asks Cloudflare Radar the same, if there is a token. */
export function radarStep(store: NsStore, net: Lookup, now: number,
    limit = LOOKUP_BATCH): Step {
	const radar = net.radar;
	if (radar === null)
		return async () => false;
	return batched(() => store.addressesDue(RADAR, now - DAY, limit),
	    async (address) => {
		const m = await radar(address).catch(() => []);
		await store.recordOrigins(address, RADAR, now, m);
	});
}

/* The lookups over HTTPS: a DoH JSON resolver, and Radar's API. */
/*
 * Limits on what the resolver and Radar may send: far beyond any real
 * answer, so that only a fault on their side reaches them.
 */
export const BODY_MAX = 64 * 1024;
export const RECORDS_MAX = 64;
export const DATA_MAX = 512;

/* A lookup that failed: an HTTP error, a body too big, or not JSON. */
export class LookupError extends Error {}

/* A response's body, refusing one longer than max bytes. */
export async function bytesMax(r: Response, max = BODY_MAX):
    Promise<Uint8Array> {
	if (!r.ok)
		throw new LookupError(`HTTP ${r.status}`);
	const parts: Uint8Array[] = [];
	let size = 0;
	if (r.body !== null) {
		const reader = r.body.getReader();
		for (;;) {
			const { done, value } = await reader.read();
			if (done)
				break;
			size += value.length;
			if (size > max) {
				await reader.cancel().catch(() => {});
				throw new LookupError(`body over ${max} bytes`);
			}
			parts.push(value);
		}
	}
	const all = new Uint8Array(size);
	let at = 0;
	for (const p of parts) {
		all.set(p, at);
		at += p.length;
	}
	return all;
}

/* A response's JSON, refusing a body longer than max bytes. */
export async function jsonMax(r: Response, max = BODY_MAX):
    Promise<unknown> {
	const all = await bytesMax(r, max);
	try {
		return JSON.parse(new TextDecoder().decode(all));
	} catch {
		throw new LookupError("not JSON");
	}
}

/* The first RECORDS_MAX entries of a list, if it is one. */
function list(x: unknown): Record<string, unknown>[] {
	return (Array.isArray(x) ? x : []).slice(0, RECORDS_MAX)
	    .filter((e) => typeof e === "object" && e !== null);
}

/* The parts of a DoH JSON answer that are used, checked. */
export function dohAnswer(j: unknown): Answer {
	const o = (typeof j === "object" && j !== null ? j : {}) as
	    Record<string, unknown>;
	return { status: typeof o.Status === "number" ? o.Status : 2,
	    ad: o.AD === true,
	    records: list(o.Answer).filter((x) => typeof x.type === "number" &&
	    typeof x.data === "string" && x.data.length <= DATA_MAX)
	    .map((x) => ({ type: x.type as number, data: x.data as string })) };
}

/* The parts of Radar's pfx2as answer that are used, checked. */
export function radarMappings(j: unknown): Mapping[] {
	const o = (typeof j === "object" && j !== null ? j : {}) as
	    { result?: { prefix_origins?: unknown } };
	return list(o.result?.prefix_origins).filter((p) =>
	    Number.isInteger(p.origin) && typeof p.prefix === "string" &&
	    p.prefix.length <= DATA_MAX &&
	    parseAddress(p.prefix.split("/")[0]) !== null)
	    .map((p) => ({ prefix: p.prefix as string, asn: p.origin as number }));
}

export function httpLookup(token: string | undefined): Lookup {
	const resolver = "https://cloudflare-dns.com/dns-query";
	return {
		resolver: "cloudflare-dns.com",
		async query(name, type) {
			const r = await fetch(`${resolver}?name=${encodeURIComponent(name)}` +
			    `&type=${type}&do=1`, { headers:
			    { accept: "application/dns-json" } });
			return dohAnswer(await jsonMax(r));
		},
		radar: token === undefined || token === "" ? null :
		    async (address) => {
			const len = address.includes(":") ? 128 : 32;
			const r = await fetch("https://api.cloudflare.com/client/v4/" +
			    "radar/bgp/routes/pfx2as?longestPrefixMatch=true&prefix=" +
			    encodeURIComponent(`${address}/${len}`),
			    { headers: { authorization: `Bearer ${token}` } });
			return radarMappings(await jsonMax(r));
		},
	};
}
