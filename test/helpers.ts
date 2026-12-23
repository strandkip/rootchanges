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
 * For the tests: a root zone signed with keys made on the spot, an
 * archive in memory, a network that serves what it is told to, and DNS
 * messages built by hand.
 */

import { type TrustAnchor, keyTag, signedData, parseSig } from
    "../src/dnssec.ts";
import { type Name, compareNames, nameText, nameWire } from
    "../src/name.ts";
import { typeText } from "../src/rdata.ts";
import { type Net, type Revision, type Store, hex } from "../src/poll.ts";
import { type History } from "../src/servers.ts";
import { type RR, parseZone, rrWire } from "../src/zone.ts";
import { zoneDigest } from "../src/zonemd.ts";
import { readdirSync, readFileSync } from "node:fs";

const subtle = crypto.subtle;

function b64(b: Uint8Array): string {
	let s = "";
	for (const c of b)
		s += String.fromCharCode(c);
	return btoa(s);
}

/* An ECDSA P-256 key pair, and its DNSKEY RDATA with these flags. */
export async function makeKey(flags: number):
    Promise<{ priv: CryptoKey; rdata: Uint8Array; tag: number }> {
	const kp = await subtle.generateKey({ name: "ECDSA",
	    namedCurve: "P-256" }, true, ["sign", "verify"]) as CryptoKeyPair;
	const raw = new Uint8Array(await subtle.exportKey("raw",
	    kp.publicKey) as ArrayBuffer);
	const rdata = Uint8Array.from([flags >> 8, flags & 0xff, 3, 13,
	    ...raw.subarray(1)]);
	return { priv: kp.privateKey, rdata, tag: keyTag(rdata) };
}

export interface Keys {
	ksk: Awaited<ReturnType<typeof makeKey>>;
	zsk: Awaited<ReturnType<typeof makeKey>>;
	anchors: TrustAnchor[];
}

export async function makeKeys(): Promise<Keys> {
	const ksk = await makeKey(257), zsk = await makeKey(256);
	const d = new Uint8Array(await subtle.digest("SHA-256",
	    Uint8Array.from([...nameWire([]), ...ksk.rdata])));
	return { ksk, zsk, anchors: [{ keyTag: ksk.tag, algorithm: 13,
	    digestType: 2, digest: hex(d) }] };
}

const T0 = Date.UTC(2026, 11, 1) / 1000;
const T1 = Date.UTC(2027, 0, 1) / 1000;

function timeText(t: number): string {
	return new Date(t * 1000).toISOString().replace(/[-:T]/g, "")
	    .slice(0, 14);
}

async function sign(rrs: RR[], type: number, key: Awaited<ReturnType<
    typeof makeKey>>, ttl: number, owner: Name = []): Promise<string> {
	const head = Uint8Array.from([type >> 8, type & 0xff, 13, owner.length,
	    ttl >>> 24, (ttl >>> 16) & 0xff, (ttl >>> 8) & 0xff, ttl & 0xff,
	    T1 >>> 24, (T1 >>> 16) & 0xff, (T1 >>> 8) & 0xff, T1 & 0xff,
	    T0 >>> 24, (T0 >>> 16) & 0xff, (T0 >>> 8) & 0xff, T0 & 0xff,
	    key.tag >> 8, key.tag & 0xff, 0]);
	const sig = parseSig(Uint8Array.from([...head, 0]))!;
	const at = (rr: RR) => compareNames(rr.owner, owner) === 0;
	const data = signedData(sig, owner, type, 1, rrs.filter((rr) =>
	    at(rr) && rr.type === type).map((rr) => rr.rdata));
	const s = new Uint8Array(await subtle.sign({ name: "ECDSA",
	    hash: "SHA-256" }, key.priv, data));
	return `${nameText(owner)}\t${ttl}\tIN\tRRSIG\t${typeText(type)} 13 ` +
	    `${owner.length} ${ttl} ${timeText(T1)} ${timeText(T0)} ` +
	    `${key.tag} . ${b64(s)}`;
}

/*
 * A root zone from before ZONEMD: every authoritative RRset signed,
 * the DNSKEY RRset by the KSK and the rest by the ZSK, as the root
 * was from 2010. Delegations' NS and glue are not signed.
 */
export async function fullySigned(serial: number, keys: Keys):
    Promise<string> {
	let text = baseZone(serial);
	for (const k of [keys.ksk, keys.zsk])
		text += `.\t172800\tIN\tDNSKEY\t${(k.rdata[0] << 8) | k.rdata[1]} ` +
		    `3 13 ${b64(k.rdata.subarray(4))}\n`;
	const rrs = parseZone(text);
	const lines: string[] = [];
	const seen = new Set<string>();
	for (const rr of rrs) {
		const id = `${nameText(rr.owner)}/${rr.type}`;
		if (seen.has(id))
			continue;
		seen.add(id);
		const apex = rr.owner.length === 0;
		if (!apex && rr.type !== 43)	/* DS alone below the apex */
			continue;
		lines.push(await sign(rrs, rr.type, rr.type === 48 ? keys.ksk :
		    keys.zsk, rr.ttl, rr.owner));
	}
	return text + lines.join("\n") + "\n";
}

/* The base of a small root zone, as tab-separated lines like IANA's. */
export function baseZone(serial: number, extra = ""): string {
	return [
		`.\t86400\tIN\tSOA\ta.root-servers.net. nstld.verisign-grs.com. ` +
		    `${serial} 1800 900 604800 86400`,
		".\t518400\tIN\tNS\ta.root-servers.net.",
		".\t518400\tIN\tNS\tb.root-servers.net.",
		"example.\t172800\tIN\tNS\tns1.example.",
		"example.\t86400\tIN\tDS\t12345 13 2 " +
		    "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef",
		"ns1.example.\t172800\tIN\tA\t192.0.2.1",
		"ns1.example.\t172800\tIN\tAAAA\t2001:db8::1",
		"xn--p1ai.\t172800\tIN\tNS\tns1.example.",
		"a.root-servers.net.\t518400\tIN\tA\t198.41.0.4",
		extra,
	].filter((l) => l !== "").join("\n") + "\n";
}

/*
 * A root zone signed with keys, with its ZONEMD, as master file text:
 * the DNSKEY RRset signed first, then the digest, which covers that
 * signature, then the ZONEMD's own signature, which it leaves out.
 */
export async function signedZone(serial: number, keys: Keys,
    extra = ""): Promise<string> {
	let text = baseZone(serial, extra);
	for (const k of [keys.ksk, keys.zsk])
		text += `.\t172800\tIN\tDNSKEY\t${(k.rdata[0] << 8) | k.rdata[1]} ` +
		    `3 13 ${b64(k.rdata.subarray(4))}\n`;
	text += await sign(parseZone(text), 48, keys.ksk, 172800) + "\n";
	const d = await zoneDigest(parseZone(text), [], 1);
	text += `.\t86400\tIN\tZONEMD\t${serial} 1 1 ${hex(d!)}\n`;
	text += await sign(parseZone(text), 63, keys.zsk, 86400) + "\n";
	return text;
}

/* When the test zones' signatures are current. */
export const NOW = Date.UTC(2026, 11, 19, 12);

export const enc = (s: string) => new TextEncoder().encode(s);

export class MemoryStore implements Store {
	saved: { rev: Revision; body: Uint8Array }[] = [];
	quarantined: { rev: Revision; body: Uint8Array }[] = [];
	problems: { at: number; text: string }[] = [];
	hist = new Map<string, History>();

	async latest(): Promise<number | null> {
		let m: number | null = null;
		for (const s of this.saved)
			if (m === null || s.rev.serial > m)
				m = s.rev.serial;
		return m;
	}
	async history(): Promise<Map<string, History>> {
		return new Map([...this.hist].map(([k, v]) => [k, { ...v }]));
	}
	async noteServer(address: string, ok: boolean, at: number,
	    serial: number | null, error: string | null): Promise<void> {
		const h = this.hist.get(address) ?? {};
		if (ok) {
			h.lastOk = at;
			if (serial !== null)
				h.lastSerial = serial;
		} else {
			h.lastFail = at;
			h.lastError = error ?? undefined;
		}
		this.hist.set(address, h);
	}
	async save(rev: Revision, body: Uint8Array): Promise<void> {
		this.saved.push({ rev, body });
	}
	async quarantine(rev: Revision, body: Uint8Array): Promise<void> {
		this.quarantined.push({ rev, body });
	}
	async problem(at: number, text: string): Promise<void> {
		this.problems.push({ at, text });
	}
}

/*
 * A network that answers as told: serials by address (null for no
 * answer), zones for AXFR by address, and the zone file.
 */
export class FakeNet implements Net {
	serials = new Map<string, number | null>();
	transfers = new Map<string, string>();
	file: string | null = null;
	asked: string[] = [];

	async soa(address: string): Promise<number> {
		this.asked.push(`soa ${address}`);
		const s = this.serials.get(address);
		if (s === undefined || s === null)
			throw new Error("connection refused");
		return s;
	}
	async axfr(address: string): Promise<{ rrs: RR[]; wire: Uint8Array }> {
		this.asked.push(`axfr ${address}`);
		const z = this.transfers.get(address);
		if (z === undefined)
			throw new Error("REFUSED");
		return { rrs: parseZone(z), wire: enc(`wire:${z}`) };
	}
	async zoneFile(): Promise<Uint8Array> {
		this.asked.push("http");
		if (this.file === null)
			throw new Error("HTTP 503");
		return enc(this.file);
	}
}

/* A DNS message, built by hand, with each record's owner compressed
 * where it repeats the question's root or an earlier owner. */
export function message(id: number, flags: number, answers: RR[],
    question: { type: number } | null = null): Uint8Array {
	const out: number[] = [id >> 8, id & 0xff, flags >> 8, flags & 0xff,
	    0, question === null ? 0 : 1, answers.length >> 8,
	    answers.length & 0xff, 0, 0, 0, 0];
	if (question !== null)
		out.push(0, question.type >> 8, question.type & 0xff, 0, 1);
	for (const rr of answers) {
		out.push(...nameWire(rr.owner), rr.type >> 8, rr.type & 0xff,
		    rr.klass >> 8, rr.klass & 0xff, rr.ttl >>> 24,
		    (rr.ttl >>> 16) & 0xff, (rr.ttl >>> 8) & 0xff, rr.ttl & 0xff,
		    rr.rdata.length >> 8, rr.rdata.length & 0xff, ...rr.rdata);
	}
	return Uint8Array.from(out);
}

export function name(s: string): Name {
	return s === "." ? [] : s.replace(/\.$/, "").split(".")
	    .map((l) => enc(l));
}

/* An AXFR as kept: each message after its two-octet length. */
export function axfr(text: string, id = 7): Uint8Array {
	const rrs = parseZone(text);
	const soa = rrs.find((r) => r.type === 6)!;
	const rest = rrs.filter((r) => r !== soa);
	const msgs = [message(id, 0x8400, [soa, ...rest.slice(0, 3)]),
	    message(id, 0x8400, [...rest.slice(3), soa])];
	const out: number[] = [];
	for (const m of msgs)
		out.push(m.length >> 8, m.length & 0xff, ...m);
	return Uint8Array.from(out);
}

/*
 * D1 is SQLite, so node:sqlite with the real migrations stands in for
 * it, through as much of D1's interface as the code under test uses.
 * node:sqlite needs no flag from Node.js 22.13.
 */
export async function database(upTo = Infinity): Promise<any> {
	const { DatabaseSync } = await import("node:sqlite");
	const db = new DatabaseSync(":memory:");
	const files = readdirSync("migrations").sort();
	/* The first n migrations; migrate() applies the rest. */
	const migrate = (from: number, to = files.length) => {
		for (const f of files.slice(from, to))
			db.exec(readFileSync(`migrations/${f}`, "utf8"));
	};
	migrate(0, Math.min(upTo, files.length));
	const statement = (sql: string, args: unknown[]): any => ({
		bind: (...a: unknown[]) => statement(sql, a),
		all: async () => ({ results: db.prepare(sql).all(...args as []) }),
		first: async () => db.prepare(sql).get(...args as []) ?? null,
		run: async () => db.prepare(sql).run(...args as []),
	});
	return { db, migrate, d1: {
		prepare: (sql: string) => statement(sql, []),
		batch: async (l: any[]) => {
			for (const st of l)
				await st.run();
		},
	} };
}

/* An R2 bucket in memory, for as much of R2 as the code uses. */
export class MemoryBucket {
	objects = new Map<string, { body: Uint8Array; etag: string;
	    customMetadata?: Record<string, string> }>();
	#etags = 0;

	async put(key: string, body: Uint8Array | string | ArrayBuffer,
	    o?: { customMetadata?: Record<string, string>; onlyIf?: Headers }):
	    Promise<object | null> {
		if (o?.onlyIf?.get("if-none-match") === "*" && this.objects.has(key))
			return null;
		const match = o?.onlyIf?.get("if-match");
		if (match != null && this.objects.get(key)?.etag !== match)
			return null;
		const etag = `e${++this.#etags}`;
		this.objects.set(key, { body: typeof body === "string" ?
		    new TextEncoder().encode(body) : new Uint8Array(body).slice(),
		    etag, customMetadata: o?.customMetadata });
		return { etag };
	}
	async head(key: string):
	    Promise<{ customMetadata?: Record<string, string> } | null> {
		const o = this.objects.get(key);
		return o === undefined ? null : { customMetadata: o.customMetadata };
	}
	async get(key: string): Promise<object | null> {
		const o = this.objects.get(key);
		if (o === undefined)
			return null;
		return { size: o.body.length, etag: o.etag,
		    body: new Blob([o.body.slice()]).stream(),
		    arrayBuffer: async () => o.body.slice().buffer };
	}
	async delete(keys: string | string[]): Promise<void> {
		for (const k of typeof keys === "string" ? [keys] : keys)
			this.objects.delete(k);
	}
	async list(o: { prefix?: string; limit?: number; delimiter?: string }):
	    Promise<{ objects: { key: string }[]; delimitedPrefixes: string[] }> {
		const prefix = o.prefix ?? "";
		const keys = [...this.objects.keys()].sort()
		    .filter((k) => k.startsWith(prefix));
		if (o.delimiter === undefined)
			return { objects: keys.slice(0, o.limit ?? 1000)
			    .map((key) => ({ key })), delimitedPrefixes: [] };
		/* Objects and prefixes in one stream, in key order, as R2 pages. */
		const objects: { key: string }[] = [], prefixes: string[] = [];
		let n = 0;
		for (const key of keys) {
			const at = key.indexOf(o.delimiter, prefix.length);
			const p = at < 0 ? null :
			    key.slice(0, at + o.delimiter.length);
			if (p !== null && p === prefixes[prefixes.length - 1])
				continue;
			if (n++ >= (o.limit ?? 1000))
				break;
			if (p === null)
				objects.push({ key });
			else
				prefixes.push(p);
		}
		return { objects, delimitedPrefixes: prefixes };
	}
}

/* An apex SOA with a serial, for journals. */
function soa(serial: number): RR {
	return parseZone(baseZone(serial))[0];
}

/* A BIND 9 journal of changes: from, to, deletions, additions. */
export function journal(cs: [number, number, (RR | Uint8Array)[], RR[]][]):
    Uint8Array {
	const body: number[] = [];
	const u32 = (a: number[], v: number) => a.push(v >>> 24, v >>> 16 & 255,
	    v >>> 8 & 255, v & 255);
	for (const [from, to, dels, adds] of cs) {
		const x: number[] = [];
		for (const rr of [soa(from), ...dels, soa(to), ...adds]) {
			const w = rr instanceof Uint8Array ? rr : rrWire(rr);
			u32(x, w.length);
			x.push(...w);
		}
		u32(body, x.length);
		u32(body, from);
		u32(body, to);
		body.push(...x);
	}
	const h = new Uint8Array(64);
	h.set(new TextEncoder().encode(";BIND LOG V9\n"));
	const dv = new DataView(h.buffer);
	dv.setUint32(16, cs[0]?.[0] ?? 0);
	dv.setUint32(20, 64);
	dv.setUint32(24, cs[cs.length - 1]?.[1] ?? 0);
	dv.setUint32(28, 64 + body.length);
	return new Uint8Array([...h, ...body]);
}

