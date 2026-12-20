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
 * Each revision's records in one form, whatever form they arrived in
 * (decision 0006): canonical (RFC 4034 section 6.2), in canonical
 * order, each record once, one per line as dig prints them. Two copies
 * of a serial hold the same records exactly when their canonical forms
 * are the same, and the SHA-256 of that form, its content digest, says
 * so without reading either. The form is kept in R2 under canonical/,
 * once for each digest, beside the bytes as received, which it never
 * replaces.
 */

import { loadZone } from "./derive.ts";
import { WireError } from "./wire.ts";
import { ZoneError } from "./name.ts";
import { message, sha256 } from "./poll.ts";
import { rrText } from "./present.ts";
import { type RR, soaSerial } from "./zone.ts";
import { compareRRs } from "./zonemd.ts";
import { batched, share, type Step } from "./work.ts";

/*
 * How many revisions one scheduled run puts in canonical form at most,
 * if its time allows: a batch, fetched in one query.
 */
export const CANONICAL_BATCH = 50;

/* The canonical form of a set of records, as text. */
export function canonicalText(rrs: RR[]): string {
	const sorted = [...rrs].sort((a, b) => compareRRs(a, b) ||
	    a.ttl - b.ttl);
	const out: string[] = [];
	for (const rr of sorted) {
		const t = rrText(rr);
		if (out.length === 0 || out[out.length - 1] !== t)
			out.push(t);
	}
	return out.map((t) => t + "\n").join("");
}

/* What servedContent needs to know of each copy of a serial. */
export interface HeldCopy {
	content: string | null;	/* "" or null when it has none */
	confidence: number;
	quarantined: boolean;
	offered: boolean;	/* its source's terms allow its file out */
}

/*
 * The content digest of the records to serve for a serial, or null
 * (Joe, 20 December 2026): the records held with most confidence, and
 * only if a copy whose source allows it to be passed on holds them
 * too. A source that does not allow that adds to confidence but never
 * decides what is served. If copies held with that confidence differ,
 * nothing is served: which is right is not known.
 */
export function servedContent(copies: HeldCopy[]): string | null {
	const usable = copies.filter((c) => !c.quarantined &&
	    c.content !== null && c.content !== "");
	if (usable.length === 0)
		return null;
	const top = Math.max(...usable.map((c) => c.confidence));
	const best = new Set(usable.filter((c) => c.confidence === top)
	    .map((c) => c.content!));
	if (best.size !== 1)
		return null;
	const [content] = best;
	return usable.some((c) => c.content === content && c.offered) ?
	    content : null;
}

/* Where the canonical form with a given digest is kept. */
export function canonicalKey(content: string): string {
	return `canonical/${content.slice(0, 2)}/${content}.zone.gz`;
}

export interface Uncanonical {
	serial: number;
	sha256: string;
	kind: string;
	object: string;
}

export interface CanonicalStore {
	/* Revisions, from any source, with no content digest yet. */
	uncanonical(limit: number): Promise<Uncanonical[]>;
	/* An archived revision's bytes, as received. */
	read(object: string): Promise<Uint8Array | null>;
	/* Keeps a canonical form, unless one with its digest is kept. */
	putCanonical(content: string, text: Uint8Array): Promise<void>;
	/* "" for a revision whose records cannot be read. */
	setContent(serial: number, sha256: string, content: string):
	    Promise<void>;
	problem(at: number, text: string): Promise<void>;
}

/*
 * Putting the revisions with no content digest yet in canonical form,
 * a revision a step, oldest first, from a batch of up to limit. One
 * whose records cannot be read, or whose SOA does not carry the serial
 * it was filed under, gets the digest "" and a problem, so it is not
 * tried every run; any other failure, such as the archive not
 * answering, is noted and tried again next run.
 */
export function canonicalStep(store: CanonicalStore, now: number,
    { limit = CANONICAL_BATCH }: { limit?: number } = {}): Step {
	return batched(() => store.uncanonical(limit), async (u) => {
		try {
			const b = await store.read(u.object);
			if (b === null)
				throw new Error(`${u.object} is missing from the archive`);
			const rrs = loadZone(u.kind, b);
			const serial = soaSerial(rrs);
			if (serial !== u.serial)
				throw new ZoneError(serial === null ? "no SOA" :
				    `its SOA serial is ${serial}`);
			const text = new TextEncoder().encode(canonicalText(rrs));
			const content = await sha256(text);
			await store.putCanonical(content, text);
			await store.setContent(u.serial, u.sha256, content);
		} catch (e) {
			await store.problem(now, `could not put ${u.serial} ` +
			    `(${u.sha256.slice(0, 16)}) in canonical form: ${message(e)}`);
			if (e instanceof WireError || e instanceof ZoneError)
				await store.setContent(u.serial, u.sha256, "");
		}
	});
}

/*
 * Puts up to limit revisions in canonical form, none begun at or after
 * until.
 */
export async function canonicalise(store: CanonicalStore, now: number,
    { limit = CANONICAL_BATCH, until = Infinity }:
    { limit?: number; until?: number } = {}): Promise<number> {
	return (await share([canonicalStep(store, now, { limit })], until))[0];
}
