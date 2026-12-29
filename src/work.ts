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
 * Sharing a scheduled run among its queues: the inbox, working out what
 * changed, and canonical forms. None has a fixed share. They take turns,
 * one item each, until every queue is empty or the run's time is up,
 * so a long queue gets the time a short or empty one leaves (Joe, 20
 * December 2026).
 */

/* One queue's next item: true once it is done, false if none is left. */
export type Step = () => Promise<boolean>;

/*
 * A step over a batch, fetched when first asked for. A queue that runs
 * through its batch is done for the run, so an item that fails and
 * stays in its queue is tried once a run, not over and over.
 */
export function batched<T>(fetch: () => Promise<T[]>,
    one: (item: T) => Promise<void>): Step {
	let items: T[] | null = null;
	let i = 0;
	return async () => {
		if (items === null)
			items = await fetch();
		if (i >= items.length)
			return false;
		await one(items[i++]);
		return true;
	};
}

/*
 * Takes turns among steps, beginning none at or after until, and says
 * how many items each did. A step that throws stops the whole share;
 * wrap one in quiet() to have it drop out alone instead.
 */
export async function share(steps: Step[], until = Infinity):
    Promise<number[]> {
	const done = steps.map(() => 0);
	let live = steps.map((_, i) => i);
	while (live.length > 0) {
		for (const i of live) {
			if (Date.now() >= until)
				return done;
			if (await steps[i]())
				done[i]++;
			else
				live = live.filter((j) => j !== i);
		}
	}
	return done;
}

/*
 * How many times an item is begun without being finished before it is
 * given up. A run that uses too much memory or time is ended with no
 * chance to say so, and would otherwise begin the same item every
 * minute, holding up everything after it.
 */
export const MAX_TRIES = 3;

/* Where the items begun and not yet finished are kept. */
export interface Tries {
	/* Notes that item is begun; how many times it has been, this one too. */
	begin(item: string): Promise<number>;
	/* Item is done with, well or badly: its count goes. */
	finish(item: string): Promise<void>;
}

/* A step that, if it throws, counts as having nothing left. */
export function quiet(step: Step): Step {
	return () => step().catch(() => false);
}
