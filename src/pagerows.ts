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
 * What the pages that draw the whole archive need, worked out once for
 * everybody. Reading it from D1 takes over a million rows for the front
 * page, and D1 charges for each, so a busy day would cost money if every
 * page made afresh did it. A scheduled run keeps the answers in R2
 * instead, when something has changed, and at most once in EVERY_MS.
 */

import type { ComplianceRows } from "./compliance.ts";
import { windowDays } from "./compliance.ts";
import type { Held } from "./coverage.ts";
import type { KeyRow } from "./keys.ts";
import type { SignRow } from "./signing.ts";
import type { SizeRow } from "./size.ts";
import type { SourceHeld } from "./sources.ts";

/*
 * Just under the quarter of an hour between polls, so that what one poll
 * brought does not hold off what the next one does.
 */
export const EVERY_MS = 14 * 60_000;

/* However quiet it is, no older than this. */
export const OLDEST_MS = 6 * 3_600_000;

export interface PageRows {
	stats: (SizeRow & SignRow & KeyRow)[];
	held: { held: Held[]; count: number };
	sources: SourceHeld[];
	/* from, the first day of its window, YYYYMMDD. */
	compliance: { from: number; rows: ComplianceRows };
}

/* When something the rows come from last changed, and they were made. */
export interface PageRowsState {
	changedAt: number;
	madeAt: number;
	from: number;
}

export interface PageRowsStore {
	pageRowsState(): Promise<PageRowsState>;
	pageRowsMade(at: number, from: number): Promise<void>;
	makePageRows<K extends keyof PageRows>(name: K, now: number):
	    Promise<PageRows[K]>;
	putPageRows<K extends keyof PageRows>(name: K, rows: PageRows[K]):
	    Promise<void>;
	getPageRows<K extends keyof PageRows>(name: K):
	    Promise<PageRows[K] | null>;
}

const NAMES = ["stats", "held", "sources", "compliance"] as const;

export function pageRowsDue(s: PageRowsState, now: number): boolean {
	const age = now - s.madeAt;
	return s.from !== windowDays(now)[0] || age >= OLDEST_MS ||
	    (s.changedAt >= s.madeAt && age >= EVERY_MS);
}

/*
 * Makes them all again if they are due; true if it did. They are marked
 * as made when it began, so that a change while it runs counts as later,
 * and only once all are kept, so that a run cut short is done again.
 */
export async function keepPageRows(store: PageRowsStore, now: number):
    Promise<boolean> {
	if (!pageRowsDue(await store.pageRowsState(), now))
		return false;
	for (const name of NAMES)
		await store.putPageRows(name, await store.makePageRows(name, now));
	await store.pageRowsMade(now, windowDays(now)[0]);
	return true;
}

/*
 * The rows for a page: those kept or, if there are none, or they cannot
 * be read, or their window is last month's, from D1.
 */
export async function pageRows<K extends keyof PageRows>(
    store: PageRowsStore, name: K, now: number): Promise<PageRows[K]> {
	const kept = await store.getPageRows(name).catch(() => null);
	if (kept !== null && (name !== "compliance" ||
	    (kept as PageRows["compliance"]).from === windowDays(now)[0]))
		return kept;
	return store.makePageRows(name, now);
}
