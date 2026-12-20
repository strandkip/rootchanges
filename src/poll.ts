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
 * One poll: ask several servers for the root SOA, and if one has a
 * serial newer than the archive's newest, fetch that revision, check
 * it, and file it. The network and the storage are passed in, so that
 * the tests can stand in for both.
 */

import { type TrustAnchor, ROOT_ANCHORS, checkDnssec, checkSignatures }
    from "./dnssec.ts";
import { type Server, type History, type Random, SERVERS, ordered, pollSet,
    standing } from "./servers.ts";
import { type RR, parseZone, soaSerial } from "./zone.ts";
import { checkZonemd, ZONEMD } from "./zonemd.ts";

export const ZONE_URL = "https://www.internic.net/domain/root.zone";
export const POLL_SERVERS = 4;
export const MAX_TRANSFERS = 4;
export const MAX_ZONE = 32 * 1024 * 1024;

/* The scheduled runs that poll: one minute in fifteen. */
export function pollDue(scheduledTime: number): boolean {
	return Math.floor(scheduledTime / 60000) % 15 === 0;
}

export interface Net {
	/* The root SOA's serial, from an authoritative answer. */
	soa(address: string): Promise<number>;
	/* An AXFR of the root: its records, and the messages as received. */
	axfr(address: string): Promise<{ rrs: RR[]; wire: Uint8Array }>;
	/* The root zone file over HTTP. */
	zoneFile(): Promise<Uint8Array>;
}

/* What the archive records about one revision. */
export interface Revision {
	serial: number;
	sha256: string;		/* of the bytes kept */
	kind: "zone" | "axfr";	/* a master file, or AXFR messages */
	source: string;		/* a URL, or "AXFR from NAME (ADDRESS)" */
	fetchedAt: number;
	size: number;
	verified: boolean;	/* ZONEMD and DNSSEC both checked */
	checks: number;		/* 2 ZONEMD and DNSSEC, 1 DNSSEC alone, 0 none */
	detail: string;		/* what the checks said */
	zonemd: string | null;	/* the matching ZONEMD's digest, hex */
	anchor: number | null;	/* the trust anchor's key tag */
	provenance: string;	/* "fetched", or where an archive came from */
	origin: string;		/* its source, a name in D1's sources */
	dataSource: string;	/* where the bytes came from (decision 0008) */
}

export interface Store {
	latest(): Promise<number | null>;
	history(): Promise<Map<string, History>>;
	noteServer(address: string, ok: boolean, at: number,
	    serial: number | null, error: string | null): Promise<void>;
	save(rev: Revision, body: Uint8Array): Promise<void>;
	quarantine(rev: Revision, body: Uint8Array): Promise<void>;
	problem(at: number, text: string): Promise<void>;
}

export function hex(b: Uint8Array): string {
	let s = "";
	for (const c of b)
		s += c.toString(16).padStart(2, "0");
	return s;
}

export async function sha256(b: Uint8Array): Promise<string> {
	return hex(new Uint8Array(await crypto.subtle.digest("SHA-256",
	    b.slice().buffer as ArrayBuffer)));
}

/* RFC 1982 comparison of two SOA serials. */
export function serialCompare(a: number, b: number): number {
	if (a === b)
		return 0;
	const d = (b - a + 0x100000000) % 0x100000000;
	return d < 0x80000000 ? -1 : 1;
}

export interface Checked {
	serial: number | null;
	verified: boolean;
	checks: number;	/* 2 ZONEMD and DNSSEC, 1 DNSSEC alone, 0 none */
	detail: string;
	zonemd: string | null;
	anchor: number | null;
}

/*
 * Checks a root zone: its ZONEMD, and the DNSSEC signatures over its
 * DNSKEY and ZONEMD RRsets. nowMs is when the signatures must be
 * current, or null for a zone from an archive.
 */
export async function checkZone(rrs: RR[], nowMs: number | null,
    anchors: TrustAnchor[] = ROOT_ANCHORS): Promise<Checked> {
	const serial = soaSerial(rrs);
	const md = await checkZonemd(rrs, []);
	const ds = await checkDnssec(rrs, [], anchors, nowMs);
	/*
	 * A zone from before ZONEMD, or with only one this cannot check,
	 * has no digest to check, so every signature in it is checked
	 * instead (decision 0006).
	 */
	const none = !rrs.some((rr) => rr.type === ZONEMD &&
	    rr.owner.length === 0) || md.unsupported === true;
	const old = none && nowMs === null ?
	    await checkSignatures(rrs, [], anchors) : null;
	return {
		serial, verified: md.ok && ds.ok,
		checks: md.ok && ds.ok ? 2 : old?.ok ? 1 : 0,
		detail: old === null ? `${md.detail}; ${ds.detail}` :
		    `${md.detail}; ${old.detail}`,
		zonemd: md.zonemd !== undefined ? hex(md.zonemd.digest) : null,
		anchor: ds.anchor ?? null,
	};
}

/*
 * How far a revision can be trusted, from 1, the lowest, to 5: 5 when
 * its ZONEMD and DNSSEC check, 4 when every signature checks but there
 * is no ZONEMD, since delegations and glue are not signed, and 1
 * otherwise, for now (Joe, 19 December 2026). Other evidence, such as
 * copies from other sources that agree, may fill in the steps between.
 */
export function confidenceOf(checks: number): number {
	return checks === 2 ? 5 : checks === 1 ? 4 : 1;
}

export function message(e: unknown): string {
	return e instanceof Error ? e.message : String(e);
}

/* Reads a master file's bytes; the root zone is ASCII. */
export function zoneText(b: Uint8Array): string {
	return new TextDecoder("latin1").decode(b);
}

export interface PollResult {
	/* "current", "filed", "failed": what this poll came to. */
	outcome: "current" | "filed" | "failed";
	newest: number | null;
	serials: { server: Server; serial: number | null; error?: string }[];
	filed?: Revision;
	notes: string[];
}

export interface PollOptions {
	servers?: Server[];
	anchors?: TrustAnchor[];
	random?: Random;
}

export async function poll(net: Net, store: Store, now: number,
    opts: PollOptions = {}): Promise<PollResult> {
	const servers = opts.servers ?? SERVERS;
	const anchors = opts.anchors ?? ROOT_ANCHORS;
	const random = opts.random ?? Math.random;
	const notes: string[] = [];
	const latest = await store.latest();
	const hist = await store.history();
	const set = pollSet(servers, hist, now, POLL_SERVERS, random);
	const answers = await Promise.all(set.map(async (server) => {
		try {
			const serial = await net.soa(server.address);
			await store.noteServer(server.address, true, now, serial, null);
			return { server, serial };
		} catch (e) {
			await store.noteServer(server.address, false, now, null,
			    `SOA: ${message(e)}`);
			return { server, serial: null, error: message(e) };
		}
	}));
	let newest: number | null = null;
	for (const a of answers)
		if (a.serial !== null && (newest === null ||
		    serialCompare(a.serial, newest) > 0))
			newest = a.serial;
	const result: PollResult = { outcome: "current", newest,
	    serials: answers, notes };
	if (newest === null) {
		result.outcome = "failed";
		await store.problem(now, "no server answered for the SOA: " +
		    answers.map((a) => `${a.server.name} (${a.server.address}): ` +
		    a.error).join("; "));
		return result;
	}
	if (latest !== null && serialCompare(newest, latest) <= 0)
		return result;

	/* The file over HTTP first, if it has caught up. */
	try {
		const body = await net.zoneFile();
		const rrs = parseZone(zoneText(body));
		const serial = soaSerial(rrs);
		if (serial === null)
			notes.push("the zone file has no SOA");
		else if (serialCompare(serial, newest) < 0)
			notes.push(`the zone file is still ${serial}`);
		else {
			const rev = await revision(rrs, body, "zone", ZONE_URL,
			    new URL(ZONE_URL).hostname, now, anchors);
			if (rev.verified) {
				await store.save(rev, body);
				result.outcome = "filed";
				result.filed = rev;
				return result;
			}
			await store.quarantine(rev, body);
			await store.problem(now, `${ZONE_URL} served ${serial}, ` +
			    `which failed its checks: ${rev.detail}`);
		}
	} catch (e) {
		notes.push(`the zone file: ${message(e)}`);
	}

	/*
	 * Then AXFR: first from the servers that gave the newest serial,
	 * then from others, each asked for its SOA first, so that one still
	 * serving a revision already seen is passed over.
	 */
	const first = answers.filter((a) => a.serial === newest)
	    .map((a) => a.server);
	const asked = new Set(answers.map((a) => a.server.address));
	const rest = ordered(servers, hist, now, random).filter((s) =>
	    !asked.has(s.address) && standing(hist.get(s.address), now) !==
	    "resting");
	let tries = 0;
	for (const server of [...first, ...rest]) {
		if (tries >= MAX_TRANSFERS)
			break;
		const where = `${server.name} (${server.address})`;
		if (!first.includes(server)) {
			try {
				const s = await net.soa(server.address);
				await store.noteServer(server.address, true, now, s, null);
				if (s !== newest)
					continue;
			} catch (e) {
				await store.noteServer(server.address, false, now, null,
				    `SOA: ${message(e)}`);
				continue;
			}
		}
		tries++;
		let got: { rrs: RR[]; wire: Uint8Array };
		try {
			got = await net.axfr(server.address);
		} catch (e) {
			await store.noteServer(server.address, false, now, null,
			    `AXFR: ${message(e)}`);
			notes.push(`AXFR from ${where}: ${message(e)}`);
			continue;
		}
		await store.noteServer(server.address, true, now, null, null);
		const rev = await revision(got.rrs, got.wire, "axfr",
		    `AXFR from ${where}`, server.name, now, anchors);
		if (rev.serial !== newest) {
			notes.push(`AXFR from ${where} gave ${rev.serial}`);
			continue;
		}
		if (!rev.verified) {
			await store.quarantine(rev, got.wire);
			await store.problem(now, `AXFR from ${where} of ${newest} ` +
			    `failed its checks: ${rev.detail}`);
			continue;
		}
		await store.save(rev, got.wire);
		result.outcome = "filed";
		result.filed = rev;
		return result;
	}
	result.outcome = "failed";
	await store.problem(now, `could not fetch ${newest}: ` +
	    (notes.length > 0 ? notes.join("; ") : "no server would transfer it"));
	return result;
}

async function revision(rrs: RR[], body: Uint8Array, kind: "zone" | "axfr",
    source: string, dataSource: string, now: number,
    anchors: TrustAnchor[]): Promise<Revision> {
	const c = await checkZone(rrs, now, anchors);
	return {
		serial: c.serial ?? 0, sha256: await sha256(body), kind, source,
		fetchedAt: now, size: body.length, verified: c.verified,
		checks: c.checks,
		detail: c.detail, zonemd: c.zonemd, anchor: c.anchor,
		provenance: "fetched",
		origin: "rootchanges", dataSource,
	};
}
