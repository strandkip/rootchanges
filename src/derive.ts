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
 * Working out what changed in each revision, after it is filed: the
 * revision and the one before it are read back from the archive,
 * parsed and compared. Everything this writes is derived, and can be
 * thrown away and worked out again from the archive.
 */

import { type Diff, diffZones, fullDiff } from "./diff.ts";
import { type Changes, summaryText } from "./summary.ts";
import { message, zoneText } from "./poll.ts";
import { rrText } from "./present.ts";
import { Axfr, WireError } from "./wire.ts";
import { ZoneError } from "./name.ts";
import { parseZone, type RR } from "./zone.ts";
import { type Stats, zoneStats } from "./stats.ts";
import { checkRevision, complianceEvents, type Result } from
    "./compliance.ts";
import { type TldDb } from "./ianadb.ts";
import { batched, MAX_TRIES, share, type Step, type Tries } from
    "./work.ts";
import { DAY_MS, dayOf } from "./coverage.ts";

/*
 * How many revisions one scheduled run works out at most, if its time
 * allows: a batch, fetched in one query.
 */
export const DERIVE_BATCH = 50;

/*
 * A revision is compared only with one at most this many days before
 * it (Joe, 21 December 2026). Further apart, while an archive is still
 * being filed, the diff would describe years of changes as one
 * revision's, and cost a great deal of time to work out; once the gap
 * is filled, rederiveAfter has it worked out again. Days go by the
 * dates in the serials, or, for a serial that is not a date (none in
 * the archive so far), by when the copy was fetched. A revision not
 * compared has no events, from its checks or otherwise, until then.
 */
export const MAX_GAP_DAYS = 7;

/*
 * The most changes, and the most characters of them, kept for one
 * revision, and the same for its events: a row in D1 holds no more than
 * 2 MB. The root zone has some 1,500 TLDs, each with one line, so a real
 * revision comes nowhere near.
 */
const MAX_KEPT = 5000;
const MAX_KEPT_TEXT = 400_000;

/* As many of the first of l as may be kept. */
export function keep<T extends { text: string }>(l: T[]): T[] {
	let size = 0;
	const n = l.findIndex((x, i) => i >= MAX_KEPT ||
	    (size += x.text.length) > MAX_KEPT_TEXT);
	return n < 0 ? l : l.slice(0, n);
}

/* The day of a revision: its serial's date, or failing that, its time. */
function dayOfKept(k: Kept): number {
	return dayOf(k.serial) ?? Math.floor(k.fetchedAt / DAY_MS);
}

/* How many days apart two revisions are. */
export function daysApart(older: Kept, newer: Kept): number {
	return dayOfKept(newer) - dayOfKept(older);
}

export interface Kept {
	serial: number;
	kind: string;
	object: string;
	fetchedAt: number;
	origin: string;		/* its source, as in sources */
	checks: number;		/* as in revisions (decision 0006) */
	/* When its first copy was filed here; null or absent if not known. */
	found?: number | null;
}

export interface Derived {
	changes: Changes;
	added: number;
	removed: number;
	summary: string;
	full: string | null;	/* the full diff; null for a baseline */
	stats: Stats | null;	/* null when error is set */
	compliance: Result[];	/* decision 0013; none when error is set */
	error: string | null;
}

export interface DeriveStore extends Tries {
	/*
	 * Checked revisions with nothing worked out yet, or no numbers,
	 * newest first, so that a back-fill never holds up today's.
	 */
	pending(limit: number): Promise<Kept[]>;
	/* The newest checked revision older than serial. */
	before(serial: number): Promise<Kept | null>;
	/* An archived revision's bytes, as received. */
	read(object: string): Promise<Uint8Array | null>;
	saveDerived(d: Derived, at: number): Promise<void>;
	/* IANA's root zone database, as last fetched, or null. */
	ianaDb(): Promise<TldDb | null>;
	/*
	 * Each name server's addresses in the DNS just after a revision:
	 * the lookups made for it, or else each name's first answered
	 * lookup in the window after at.
	 */
	lookupsFor(serial: number, at: number): Promise<Map<string, string[]>>;
	problem(at: number, text: string): Promise<void>;
}

/*
 * A revision's records from its bytes: a master file, or AXFR messages
 * each after its two-octet length.
 */
export function loadZone(kind: string, b: Uint8Array): RR[] {
	if (kind === "zone")
		return parseZone(zoneText(b));
	if (kind !== "axfr")
		throw new Error(`unknown kind ${kind}`);
	let ax: Axfr | null = null;
	for (let p = 0; p < b.length;) {
		if (p + 2 > b.length)
			throw new WireError("truncated length");
		const len = (b[p] << 8) | b[p + 1];
		if (p + 2 + len > b.length || len < 12)
			throw new WireError("truncated message");
		const msg = b.subarray(p + 2, p + 2 + len);
		ax ??= new Axfr((msg[0] << 8) | msg[1]);
		ax.add(msg);
		p += 2 + len;
	}
	if (ax === null)
		throw new WireError("no messages");
	return ax.records();
}

async function records(store: DeriveStore, k: Kept): Promise<RR[]> {
	const b = await store.read(k.object);
	if (b === null)
		throw new Error(`${k.object} is missing from the archive`);
	return loadZone(k.kind, b);
}

/*
 * What changed in one revision, against the one before it, if that is
 * no more than MAX_GAP_DAYS earlier. Otherwise it is worked out as a
 * baseline, with nearest saying which revision was too far back.
 */
export async function deriveOne(store: DeriveStore, k: Kept):
    Promise<Derived> {
	const held = await store.before(k.serial);
	const prev = held !== null && daysApart(held, k) <= MAX_GAP_DAYS ?
	    held : null;
	const newer = await records(store, k);
	const older = prev === null ? null : await records(store, prev);
	const d: Diff = diffZones(older ?? [], newer);
	const db = await store.ianaDb();
	/* The serial is checked against the one before, however far. */
	const compliance = await checkRevision(k.serial, held?.serial ?? null,
	    k.fetchedAt, newer, { db,
	    lookups: await store.lookupsFor(k.serial, k.fetchedAt) });
	/*
	 * The revision before's results, to see what changed, each judged
	 * by the references in force on its own date (decision 0013): a
	 * pair either side of a reference's start can make an event. Its
	 * serial is not checked here, so every revision whose serial is
	 * inconsistent makes its own event.
	 */
	const earlier = prev === null || older === null ? [] :
	    await checkRevision(prev.serial, null, prev.fetchedAt, older, { db,
	    lookups: await store.lookupsFor(prev.serial, prev.fetchedAt) });
	const events = prev === null ? [] : keep([...d.events,
	    ...complianceEvents(earlier, compliance)]);
	const lines = prev === null ? [] : keep(d.lines);
	if (prev !== null && lines.length < d.lines.length)
		lines.push({ tld: ".", text: `${d.lines.length - lines.length} ` +
		    "more changes, too many to list." });
	const changes: Changes = {
		serial: k.serial, previous: prev?.serial ?? null,
		nearest: prev === null ? held?.serial ?? null : null,
		fetchedAt: k.fetchedAt, origin: k.origin, checks: k.checks,
		tlds: d.tlds,
		lines, rrsig: d.rrsig, nsec: d.nsec, events,
		found: k.found ?? null,
	};
	return {
		changes, added: prev === null ? 0 : d.added.length,
		removed: prev === null ? 0 : d.removed.length,
		summary: summaryText(changes),
		full: prev === null ? null : fullDiff(prev.serial, k.serial, d, rrText),
		stats: zoneStats(k.serial, newer),
		compliance,
		error: null,
	};
}

/* What is saved for a revision that cannot be worked out. */
function failed(k: Kept, error: string): Derived {
	return { changes: { serial: k.serial, previous: null,
	    fetchedAt: k.fetchedAt, origin: k.origin, checks: k.checks, tlds: 0,
	    lines: [], rrsig: { added: 0, removed: 0 },
	    nsec: { added: 0, removed: 0 }, events: [] }, added: 0, removed: 0,
	    summary: "", full: null, stats: null, compliance: [], error };
}

/*
 * Working out what changed, a revision a step, newest first, from a
 * batch of up to limit. One whose records cannot be read is noted as a
 * problem and saved with its error, so that it is not tried again every
 * run (delete its row to try again), and so is one that MAX_TRIES runs
 * began and none finished or could save. Any other failure, such as the
 * archive not answering, is noted and tried again next run. None holds
 * up the revisions after it.
 */
export function deriveStep(store: DeriveStore, now: number,
    { limit = DERIVE_BATCH }: { limit?: number } = {}): Step {
	return batched(() => store.pending(limit), async (k) => {
		const item = `changes in ${k.serial}`;
		const what = `could not work out what changed in ${k.serial}: `;
		let d: Derived;
		if (await store.begin(item) > MAX_TRIES) {
			d = failed(k, `${MAX_TRIES} runs began it and did not finish`);
			await store.problem(now, what + d.error);
		} else
			try {
				d = await deriveOne(store, k);
			} catch (e) {
				await store.problem(now, what + message(e));
				if (!(e instanceof WireError || e instanceof ZoneError)) {
					await store.finish(item);
					return;
				}
				d = failed(k, message(e));
			}
		try {
			await store.saveDerived(d, now);
		} catch (e) {
			/* Its count stays, so that it is given up in the end. */
			await store.problem(now, `could not save what changed in ` +
			    `${k.serial}: ${message(e)}`);
			return;
		}
		await store.finish(item);
	});
}

/* Works out up to limit revisions, none begun at or after until. */
export async function derive(store: DeriveStore, now: number,
    { limit = DERIVE_BATCH, until = Infinity }:
    { limit?: number; until?: number } = {}): Promise<number> {
	return (await share([deriveStep(store, now, { limit })], until))[0];
}
