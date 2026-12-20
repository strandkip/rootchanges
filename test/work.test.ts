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
import { batched, quiet, share, type Step } from "../src/work.ts";

/* A queue of n items that records each one done in log. */
function queue(name: string, n: number, log: string[]): Step {
	let left = n;
	return async () => {
		if (left === 0)
			return false;
		left--;
		log.push(name);
		return true;
	};
}

test("Queues take turns, and an empty one leaves its time to the rest", async () => {
	const log: string[] = [];
	assert.deepEqual(await share([queue("a", 1, log), queue("b", 3, log),
	    queue("c", 0, log)]), [1, 3, 0]);
	assert.deepEqual(log, ["a", "b", "b", "b"]);
	const log2: string[] = [];
	await share([queue("a", 2, log2), queue("b", 2, log2)]);
	assert.deepEqual(log2, ["a", "b", "a", "b"]);
});

test("Nothing is begun once time is up", async () => {
	const log: string[] = [];
	assert.deepEqual(await share([queue("a", 5, log)], Date.now() - 1), [0]);
	assert.deepEqual(log, []);
	/* The clock passes the limit during the third item. */
	const until = Date.now() + 60_000;
	const now = Date.now;
	let n = 0;
	const slow: Step = async () => {
		if (++n === 3)
			Date.now = () => until;
		return true;
	};
	try {
		assert.deepEqual(await share([slow, queue("b", 9, log)], until), [3, 2]);
	} finally {
		Date.now = now;
	}
});

test("A batch is fetched once, and a queue is done when it runs out", async () => {
	let fetched = 0;
	const seen: number[] = [];
	const step = batched(async () => {
		fetched++;
		return [1, 2];
	}, async (x) => {
		seen.push(x);
	});
	assert.deepEqual(await share([step]), [2]);
	assert.equal(await step(), false);
	assert.equal(fetched, 1);
	assert.deepEqual(seen, [1, 2]);
});

test("A queue that fails drops out alone when quiet", async () => {
	const log: string[] = [];
	const broken: Step = async () => {
		throw new Error("no D1");
	};
	await assert.rejects(share([broken, queue("b", 2, log)]), /no D1/);
	assert.deepEqual(await share([quiet(broken), queue("b", 2, log)]), [0, 2]);
	assert.deepEqual(log, ["b", "b"]);
});

test("A queue that fails partway drops out alone when quiet, keeping what it did", async () => {
	const log: string[] = [];
	let n = 0;
	const flaky: Step = async () => {
		if (++n === 3)
			throw new Error("R2 went away");
		log.push("f");
		return true;
	};
	assert.deepEqual(await share([quiet(flaky), queue("b", 4, log)]),
	    [2, 4]);
	assert.deepEqual(log, ["f", "b", "f", "b", "b", "b"]);
});
