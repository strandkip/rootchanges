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
 * IANA's root zone database (decision 0013, group 4), as the JSON that
 * IANA publishes beside its pages: every TLD it lists, with its status
 * (active, retired, reserved, eligible) and type. Fetched at most once
 * a day; each version as received is kept in R2 under references/, and
 * the newest one's names and statuses in D1, for the checks that every
 * delegated TLD is listed and that no reserved name is delegated (Joe,
 * 21 December 2026).
 */

import { bytesMax, LookupError } from "./nameservers.ts";
import { batched, type Step } from "./work.ts";

export const IANA_DB = "https://data.iana.org/TLD/v1/tlds.json";
/* Far beyond the 3 MB it is now. */
export const IANA_DB_MAX = 32 * 1024 * 1024;
/* Fewer than this, and the file is not what it should be. */
const IANA_DB_MIN = 1000;
const DAY = 86_400_000;

export interface Tld {
	name: string;		/* an A-label, lower case, no dot */
	status: string;		/* "active", "retired", "reserved", ... */
	type: string;		/* "generic", "country-code", ... */
}

export interface TldDb {
	generated: number;	/* when IANA generated it, ms */
	tlds: Tld[];
}

const WORD = /^[a-z][a-z-]{0,31}$/;
/*
 * The statuses IANA's file uses. Another is refused, so that a new one
 * is seen as a failure to read the file, not passed over as not
 * reserved.
 */
export const STATUSES = ["active", "retired", "reserved", "eligible"];
const LABEL = /^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?$/;

/* The parts of the file that are used, checked; anything odd refuses it. */
export function parseTldDb(j: unknown): TldDb {
	const o = j as { meta?: { generated?: unknown }, domains?: unknown };
	const g = typeof o?.meta?.generated === "string" ?
	    Date.parse(o.meta.generated) : NaN;
	if (!Number.isFinite(g))
		throw new LookupError("no date it was generated");
	if (!Array.isArray(o.domains) || o.domains.length < IANA_DB_MIN ||
	    o.domains.length > 100_000)
		throw new LookupError("not a list of TLDs");
	const tlds: Tld[] = [];
	const seen = new Set<string>();
	for (const d of o.domains) {
		const { name, status, type } = (d ?? {}) as Record<string, unknown>;
		if (typeof name !== "string" || !LABEL.test(name) ||
		    typeof status !== "string" || !STATUSES.includes(status) ||
		    typeof type !== "string" || !WORD.test(type) || seen.has(name))
			throw new LookupError("a TLD that is not as expected");
		seen.add(name);
		tlds.push({ name, status, type });
	}
	return { generated: g, tlds };
}

export interface IanaStore {
	/* When the database was last asked for, whatever came of it. */
	ianaAskedAt(): Promise<number | null>;
	noteIanaAsked(at: number, error: string | null): Promise<void>;
	/* The newest version held. */
	ianaDb(): Promise<TldDb | null>;
	/*
	 * Keeps a new version: its bytes in R2, its names in D1, and has
	 * the revisions it may judge differently checked again.
	 */
	saveIanaDb(db: TldDb, bytes: Uint8Array, at: number): Promise<void>;
	problem(at: number, text: string): Promise<void>;
}

/* Asks for IANA's database once a day, keeping each new version. */
export function ianaDbStep(store: IanaStore,
    get: (url: string) => Promise<Response>, now: number): Step {
	return batched(async () => {
		const at = await store.ianaAskedAt();
		return at !== null && at > now - DAY ? [] : [IANA_DB];
	}, async (url) => {
		/*
		 * Noted as asked before asking, so that a run that dies on the
		 * way waits a day too, and as unanswered until it is answered.
		 */
		await store.noteIanaAsked(now, "no answer yet");
		try {
			const bytes = await bytesMax(await get(url), IANA_DB_MAX);
			let j: unknown;
			try {
				j = JSON.parse(new TextDecoder().decode(bytes));
			} catch {
				throw new LookupError("not JSON");
			}
			const db = parseTldDb(j);
			const held = await store.ianaDb();
			if (held === null || held.generated !== db.generated)
				await store.saveIanaDb(db, bytes, now);
			await store.noteIanaAsked(now, null);
		} catch (e) {
			const error = e instanceof Error ? e.message : String(e);
			await store.noteIanaAsked(now, error);
			await store.problem(now, `could not read IANA's root zone ` +
			    `database: ${error}`);
		}
	});
}
