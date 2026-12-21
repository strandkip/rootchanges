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
 * How far a copy of a revision can be trusted, from 1, the lowest, to
 * 5, worked out from evidence kept with it by a written rule (decision
 * 0014): what its checks found, and how many independent copies hold
 * the same records.
 *
 *   5  ZONEMD and DNSSEC check.
 *   4  DNSSEC checks, no ZONEMD, and two or more independent copies
 *      agree.
 *   3  DNSSEC checks, one copy; or nothing to check, and three or more
 *      independent copies agree.
 *   2  Nothing to check, and two independent copies agree.
 *   1  One copy with nothing to check, or a check that failed.
 *
 * Signatures do not cover delegations and glue, most of the root zone,
 * so a signed copy alone is put level with three unsigned copies that
 * agree: agreement is what guards what signatures do not.
 */

import { batched, type Step } from "./work.ts";

/*
 * The rule's version, kept with each grade: a copy graded by an older
 * one is graded again, so a change here reaches every copy held.
 * Version 1 was decision 0006's: 5, 4 or 1 from the checks alone.
 */
export const CONFIDENCE_RULE = 2;

/* What the rule needs of each copy of a serial. */
export interface Evidence {
	origin: string;		/* its collection, a row in sources */
	dataSource: string;	/* where the collection had it; "unknown" */
	checks: number;		/* 2 ZONEMD and DNSSEC, 1 DNSSEC alone, 0 none */
	quarantined: boolean;	/* it failed its checks */
	content: string | null;	/* its records' digest; null or "" if none */
	counts: boolean;	/* its source is usable, so it may vouch */
}

export interface Grade {
	confidence: number;
	agreeing: number;	/* independent copies holding its records */
}

/* The level, from the checks and the independent copies that agree. */
export function confidenceOf(checks: number, agreeing: number,
    quarantined: boolean): number {
	if (quarantined)
		return 1;
	if (checks === 2)
		return 5;
	if (checks === 1)
		return agreeing >= 2 ? 4 : 3;
	return agreeing >= 3 ? 3 : agreeing === 2 ? 2 : 1;
}

/*
 * How many of these copies, all holding the same records, are
 * independent of one another (Joe, 21 December 2026): copies in
 * different collections are, and so are copies in one collection from
 * different data sources, such as two root servers. A copy whose data
 * source is unknown counts only as its collection's one, and not at all
 * beside a known one there, since it may have come from that.
 */
export function independent(copies: { origin: string;
    dataSource: string }[]): number {
	const known = new Map<string, Set<string>>();
	for (const c of copies) {
		let s = known.get(c.origin);
		if (s === undefined)
			known.set(c.origin, s = new Set());
		if (c.dataSource !== "unknown")
			s.add(c.dataSource);
	}
	let n = 0;
	for (const s of known.values())
		n += Math.max(1, s.size);
	return n;
}

/*
 * Each copy's grade, in the order given, from all the copies of one
 * serial. Only copies that count, that passed their checks and whose
 * records are known vouch for others; a copy that does not still gets
 * the grade its records earn among those that do.
 */
export function grade(copies: Evidence[]): Grade[] {
	const vouching = (c: Evidence) => c.counts && !c.quarantined &&
	    c.content !== null && c.content !== "";
	return copies.map((c) => {
		if (c.quarantined)
			return { confidence: 1, agreeing: 0 };
		const same = c.content === null || c.content === "" ? [c] :
		    copies.filter((o) => o === c || (vouching(o) &&
		    o.content === c.content));
		const agreeing = independent(same);
		const checks = Math.max(...same.map((o) => o.checks));
		return { confidence: confidenceOf(checks, agreeing, false),
		    agreeing };
	});
}

/* Why a copy has its grade, in words, as pages and files give it. */
export function basisText(checks: number, agreeing: number,
    quarantined: boolean): string {
	if (quarantined)
		return "failed its checks";
	if (checks === 2)
		return "ZONEMD and DNSSEC";
	const copies = agreeing >= 2 ?
	    `${agreeing} independent copies agree` : "";
	if (checks === 1)
		return copies === "" ? "DNSSEC" : `DNSSEC, and ${copies}`;
	return copies === "" ? "one copy, unchecked" : `unchecked, ${copies}`;
}

/*
 * How many serials one scheduled run grades again at most, if its time
 * allows: a batch, fetched in one query.
 */
export const GRADE_BATCH = 50;

export interface GradeStore {
	/* Serials with a copy graded by an older rule, newest first. */
	ungraded(limit: number): Promise<number[]>;
	/* Grades every copy of a serial by this rule. */
	regrade(serial: number): Promise<void>;
}

/*
 * Grading again the serials graded by an older rule, a serial a step,
 * newest first, from a batch of up to limit. A serial that fails stays
 * for the next run.
 */
export function gradeStep(store: GradeStore,
    { limit = GRADE_BATCH }: { limit?: number } = {}): Step {
	return batched(() => store.ungraded(limit), (s) => store.regrade(s));
}
