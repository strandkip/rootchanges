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
 * Filing zones from other people's archives (decisions 0005 and 0006).
 * An importer puts each zone in R2 under inbox/ORIGIN/NAME.zone.gz,
 * gzipped, beside NAME.json, which says where it came from:
 *
 *	{ "source": "AXFR from k.root-servers.net, in owner/repo",
 *	  "fetchedAt": 1468368000000,
 *	  "provenance": "owner/repo commit 0123abc, path (2016-07-13)",
 *	  "dataSource": "k.root-servers.net" }
 *
 * fetchedAt is when it was fetched, as best the archive says, in
 * milliseconds. dataSource, which may be left out, is where the bytes
 * came from (decision 0008). Each is checked as an archived zone, with
 * no clock, and filed under ORIGIN, which must name a row in sources;
 * a copy whose records match one already filed from the same origin
 * and data source is dropped.
 * What the inbox held is removed once filed or refused: the archive it
 * came from still has it.
 */

import { canonicalText } from "./canonical.ts";
import { loadZone } from "./derive.ts";
import { WireError } from "./wire.ts";
import { ZoneError } from "./name.ts";
import { type Revision, checkZone, message, sha256 } from "./poll.ts";
import { soaSerial } from "./zone.ts";
import { type TrustAnchor, ROOT_ANCHORS } from "./dnssec.ts";
import { DAY_MS, serialDate } from "./coverage.ts";
import { batched, MAX_TRIES, share, type Step, type Tries } from
    "./work.ts";

/*
 * How many inbox zones one scheduled run files at most, if its time
 * allows: a batch, from one listing.
 */
export const INBOX_BATCH = 50;

/* The longest sidecar or zone the inbox takes, in octets. */
const MAX_SIDECAR = 4096;
export const MAX_INBOX_ZONE = 32 * 1024 * 1024;

/* The day the signed root zone was first published: from 2010071501. */
const ROOT_SIGNED = 20100715;

/*
 * The highest serial an archived zone can have: none is dated after
 * today, give or take two days for clocks and time zones. A mistaken
 * one would pass for the newest revision.
 */
function lastSerial(now: number): number {
	const d = new Date(now + 2 * DAY_MS).toISOString().slice(0, 10);
	return Number(d.replaceAll("-", "")) * 100 + 99;
}

export interface Sidecar {
	source: string;
	fetchedAt: number;
	provenance: string;
	dataSource?: string;
}

/*
 * The first serial of the day IANA's Root Zone Management system went
 * live, 21 July 2011. From then on, IANA's corpus holds IANA's own
 * copies; before, what others gave it (Joe, 20 December 2026).
 */
export const RZM_FIRST = 2011072100;

/* Where a copy came from, when its sidecar does not say. */
export function defaultDataSource(origin: string, serial: number): string {
	if (origin === "root-zone-history" && serial >= RZM_FIRST)
		return "IANA";
	return "unknown";
}

export interface InboxStore extends Tries {
	/* Up to limit sidecars' keys, inbox/ORIGIN/NAME.json, oldest name first. */
	inbox(limit: number): Promise<string[]>;
	/* An inbox object's bytes, gunzipped if its name ends .gz. */
	inboxRead(key: string, max: number): Promise<Uint8Array | null>;
	inboxRemove(keys: string[]): Promise<void>;
	/* Is this the name of a row in sources? */
	isSource(origin: string): Promise<boolean>;
	/* Has origin a copy of serial with these records from dataSource? */
	hasContent(origin: string, dataSource: string, serial: number,
	    content: string): Promise<boolean>;
	save(rev: Revision, body: Uint8Array): Promise<void>;
	quarantine(rev: Revision, body: Uint8Array): Promise<void>;
	putCanonical(content: string, text: Uint8Array): Promise<void>;
	setContent(serial: number, sha256: string, content: string):
	    Promise<void>;
	/*
	 * Forgets what was worked out for the serial after this one, so
	 * that it is worked out again against the one filed before it.
	 */
	rederiveAfter(serial: number): Promise<void>;
	problem(at: number, text: string): Promise<void>;
}

/* A sidecar, checked: anything else in it is refused. */
export function parseSidecar(b: Uint8Array): Sidecar {
	let j: unknown;
	try {
		j = JSON.parse(new TextDecoder("utf-8", { fatal: true,
		    ignoreBOM: false }).decode(b));
	} catch {
		throw new ZoneError("the sidecar is not JSON");
	}
	const o = j as Record<string, unknown>;
	const keys = typeof j === "object" && j !== null ?
	    Object.keys(o).sort().join() : "";
	if (typeof j !== "object" || j === null || Array.isArray(j) ||
	    (keys !== "fetchedAt,provenance,source" &&
	    keys !== "dataSource,fetchedAt,provenance,source") ||
	    (o.dataSource !== undefined && (typeof o.dataSource !== "string" ||
	    !/^[A-Za-z0-9][A-Za-z0-9.-]{0,252}$/.test(o.dataSource))) ||
	    typeof o.source !== "string" || typeof o.provenance !== "string" ||
	    o.source.length === 0 || o.source.length > 200 ||
	    o.provenance.length === 0 || o.provenance.length > 1000 ||
	    !Number.isSafeInteger(o.fetchedAt) || (o.fetchedAt as number) < 0)
		throw new ZoneError("the sidecar should hold source, fetchedAt, " +
		    "provenance and perhaps dataSource, and nothing else");
	const side: Sidecar = { source: o.source, fetchedAt: o.fetchedAt as
	    number, provenance: o.provenance };
	if (typeof o.dataSource === "string")
		side.dataSource = o.dataSource;
	return side;
}

/* ORIGIN and NAME from inbox/ORIGIN/NAME.json, or null. */
export function inboxName(key: string): { origin: string; name: string } |
    null {
	const m = /^inbox\/([a-z0-9][a-z0-9-]{0,62})\/([A-Za-z0-9._-]{1,200})\.json$/
	    .exec(key);
	return m === null ? null : { origin: m[1], name: m[2] };
}

/*
 * Files one inbox zone, or says why not. Throws only when the store
 * fails, so that the zone stays in the inbox for the next run.
 */
export async function fileOne(store: InboxStore, key: string,
    now: number, anchors: TrustAnchor[] = ROOT_ANCHORS): Promise<string> {
	const n = inboxName(key);
	if (n === null)
		return "not an inbox sidecar's name";
	if (!await store.isSource(n.origin))
		return `${n.origin} is not a source`;
	const sideBytes = await store.inboxRead(key, MAX_SIDECAR);
	const zoneKey = `inbox/${n.origin}/${n.name}.zone.gz`;
	const body = await store.inboxRead(zoneKey, MAX_INBOX_ZONE);
	if (sideBytes === null)
		return "its sidecar is missing or too big";
	if (body === null)
		return `${zoneKey} is missing or too big`;
	let side: Sidecar;
	let rrs;
	try {
		side = parseSidecar(sideBytes);
		rrs = loadZone("zone", body);
	} catch (e) {
		if (e instanceof ZoneError || e instanceof WireError)
			return message(e);
		throw e;
	}
	const serial = soaSerial(rrs);
	if (serial === null)
		return "it has no SOA";
	if (serial > lastSerial(now))
		return `its serial, ${serial}, is in the future`;
	const text = new TextEncoder().encode(canonicalText(rrs));
	const content = await sha256(text);
	const dataSource = side.dataSource ?? defaultDataSource(n.origin,
	    serial);
	if (await store.hasContent(n.origin, dataSource, serial, content))
		return "filed";
	const c = await checkZone(rrs, null, anchors);
	const rev: Revision = {
		serial, sha256: await sha256(body), kind: "zone",
		source: side.source, fetchedAt: side.fetchedAt, size: body.length,
		verified: c.verified, checks: c.checks, detail: c.detail,
		zonemd: c.zonemd, anchor: c.anchor, provenance: side.provenance,
		origin: n.origin, dataSource,
	};
	/*
	 * Before the root was signed, in July 2010, nothing can be checked;
	 * after, a zone that fails its checks is quarantined, and so is one
	 * with no DNSKEY to check it by.
	 */
	const signed = (serialDate(serial) ?? 0) > ROOT_SIGNED ||
	    rrs.some((rr) => rr.type === 48 && rr.owner.length === 0);
	await store.putCanonical(content, text);
	if (c.checks === 0 && signed)
		await store.quarantine(rev, body);
	else {
		await store.save(rev, body);
		await store.rederiveAfter(serial);
	}
	await store.setContent(serial, rev.sha256, content);
	return "filed";
}

/*
 * Filing from the inbox, a zone a step, oldest name first, from a batch
 * of up to limit. A zone that is refused is noted as a problem and
 * removed with its sidecar; one the store failed on stays for the next
 * run. One that MAX_TRIES runs began and none finished is refused too.
 */
export function inboxStep(store: InboxStore, now: number,
    { limit = INBOX_BATCH, anchors = ROOT_ANCHORS }:
    { limit?: number; anchors?: TrustAnchor[] } = {}): Step {
	return batched(() => store.inbox(limit), async (key) => {
		let r: string;
		if (await store.begin(key) > MAX_TRIES)
			r = `${MAX_TRIES} runs began it and did not finish`;
		else
			try {
				r = await fileOne(store, key, now, anchors);
			} catch (e) {
				await store.finish(key);
				await store.problem(now, `could not file ${key}: ` +
				    message(e));
				return;
			}
		if (r !== "filed")
			await store.problem(now, `refused ${key}: ${r}`);
		await store.inboxRemove([key, key.replace(/\.json$/, ".zone.gz")]);
		await store.finish(key);
	});
}

/* Files up to limit zones, none begun at or after until. */
export async function fileInbox(store: InboxStore, now: number,
    { limit = INBOX_BATCH, anchors = ROOT_ANCHORS, until = Infinity }:
    { limit?: number; anchors?: TrustAnchor[]; until?: number } = {}):
    Promise<number> {
	return (await share([inboxStep(store, now, { limit, anchors })],
	    until))[0];
}
