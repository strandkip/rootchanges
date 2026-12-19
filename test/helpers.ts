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
import { type Name, nameWire } from "../src/name.ts";
import { type Net, type Revision, type Store, hex } from "../src/poll.ts";
import { type History } from "../src/servers.ts";
import { type RR, parseZone } from "../src/zone.ts";
import { zoneDigest } from "../src/zonemd.ts";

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
    typeof makeKey>>, ttl: number): Promise<string> {
	const head = Uint8Array.from([type >> 8, type & 0xff, 13, 0,
	    ttl >>> 24, (ttl >>> 16) & 0xff, (ttl >>> 8) & 0xff, ttl & 0xff,
	    T1 >>> 24, (T1 >>> 16) & 0xff, (T1 >>> 8) & 0xff, T1 & 0xff,
	    T0 >>> 24, (T0 >>> 16) & 0xff, (T0 >>> 8) & 0xff, T0 & 0xff,
	    key.tag >> 8, key.tag & 0xff, 0]);
	const sig = parseSig(Uint8Array.from([...head, 0]))!;
	const data = signedData(sig, [], type, 1, rrs.filter((rr) =>
	    rr.owner.length === 0 && rr.type === type).map((rr) => rr.rdata));
	const s = new Uint8Array(await subtle.sign({ name: "ECDSA",
	    hash: "SHA-256" }, key.priv, data));
	const tn = type === 48 ? "DNSKEY" : "ZONEMD";
	return `.\t${ttl}\tIN\tRRSIG\t${tn} 13 0 ${ttl} ${timeText(T1)} ` +
	    `${timeText(T0)} ${key.tag} . ${b64(s)}`;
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
