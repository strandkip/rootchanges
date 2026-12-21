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

import assert from "node:assert/strict";
import { test } from "node:test";
import { basisText, confidenceOf, type Evidence, grade, gradeStep,
    independent } from "../src/confidence.ts";

test("Confidence follows the written rule, level by level", () => {
	/* ZONEMD and DNSSEC: 5, however many copies. */
	assert.equal(confidenceOf(2, 1, false), 5);
	assert.equal(confidenceOf(2, 3, false), 5);
	/* DNSSEC alone: 3, and 4 once a second independent copy agrees. */
	assert.equal(confidenceOf(1, 1, false), 3);
	assert.equal(confidenceOf(1, 2, false), 4);
	assert.equal(confidenceOf(1, 5, false), 4);
	/* Nothing to check: 1, 2 for two copies, 3 for three or more. */
	assert.equal(confidenceOf(0, 1, false), 1);
	assert.equal(confidenceOf(0, 2, false), 2);
	assert.equal(confidenceOf(0, 3, false), 3);
	assert.equal(confidenceOf(0, 9, false), 3);
	/* A failed check: 1, whatever else. */
	assert.equal(confidenceOf(2, 3, true), 1);
});

test("Copies are independent across collections, or across known " +
    "data sources in one", () => {
	const c = (origin: string, dataSource: string) => ({ origin,
	    dataSource });
	assert.equal(independent([c("a", "unknown")]), 1);
	assert.equal(independent([c("a", "unknown"), c("b", "unknown")]), 2);
	/* Two root servers into one collection. */
	assert.equal(independent([c("tldr", "b.root-servers.net"),
	    c("tldr", "k.root-servers.net")]), 2);
	/* The same server twice into one collection is one. */
	assert.equal(independent([c("tldr", "k.root-servers.net"),
	    c("tldr", "k.root-servers.net")]), 1);
	/* Unknown beside known in one collection may be the same. */
	assert.equal(independent([c("a", "unknown"),
	    c("a", "k.root-servers.net")]), 1);
	assert.equal(independent([c("a", "unknown"), c("a", "unknown")]), 1);
	assert.equal(independent([c("a", "unknown"), c("b", "IANA"),
	    c("b", "www.internic.net"), c("c", "lax.xfr.dns.icann.org")]), 4);
});

const copy = (o: Partial<Evidence>): Evidence => ({ origin: "a",
    dataSource: "unknown", checks: 0, quarantined: false, content: "x",
    counts: true, ...o });

test("Each copy is graded by the copies that hold its records", () => {
	const g = grade([
		copy({ origin: "a" }),
		copy({ origin: "b" }),
		copy({ origin: "c", content: "y" }),	/* other records */
		copy({ origin: "d", quarantined: true }),	/* failed */
		copy({ origin: "e", counts: false }),	/* not usable */
		copy({ origin: "f", content: null }),	/* not read yet */
		copy({ origin: "g", content: "" }),	/* unreadable */
	]);
	assert.deepEqual(g, [
		{ confidence: 2, agreeing: 2 },
		{ confidence: 2, agreeing: 2 },
		{ confidence: 1, agreeing: 1 },
		{ confidence: 1, agreeing: 0 },
		/* Vouched for by a and b, but vouches for neither. */
		{ confidence: 3, agreeing: 3 },
		{ confidence: 1, agreeing: 1 },
		{ confidence: 1, agreeing: 1 },
	]);
});

test("A copy's records are vouched for by the best check among them", () => {
	const g = grade([
		copy({ origin: "rootchanges", dataSource: "www.internic.net",
		    checks: 2 }),
		copy({ origin: "b", checks: 1 }),
		copy({ origin: "c", checks: 1, content: "y" }),
		copy({ origin: "d", checks: 1, content: "y" }),
	]);
	assert.deepEqual(g.map((x) => x.confidence), [5, 5, 4, 4]);
	/* One signed copy is level with three unsigned ones that agree. */
	assert.equal(grade([copy({ checks: 1 })])[0].confidence,
	    grade([copy({ origin: "a" }), copy({ origin: "b" }),
	    copy({ origin: "c" })])[0].confidence);
});

test("Why a copy has its grade, in words", () => {
	assert.equal(basisText(2, 1, false), "ZONEMD and DNSSEC");
	assert.equal(basisText(1, 1, false), "DNSSEC");
	assert.equal(basisText(1, 2, false),
	    "DNSSEC, and 2 independent copies agree");
	assert.equal(basisText(0, 1, false), "one copy, unchecked");
	assert.equal(basisText(0, 3, false),
	    "unchecked, 3 independent copies agree");
	assert.equal(basisText(2, 2, true), "failed its checks");
});

test("Serials graded by an older rule are graded again, a batch a run",
    async () => {
	const done: number[] = [];
	const step = gradeStep({
		ungraded: async (n) => [3, 2, 1].slice(0, n),
		regrade: async (s) => { done.push(s); },
	}, { limit: 2 });
	while (await step())
		;
	assert.deepEqual(done, [3, 2]);
});
