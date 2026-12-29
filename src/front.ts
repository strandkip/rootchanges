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
 * What stands in front of the pages: Cloudflare's cache, which keeps each
 * page for the minute that a browser may, and then a limit on how many
 * answers each client can have made afresh. Many pages read the whole
 * archive's index, so one made for every request would cost more than
 * it should.
 */

import { clientKey } from "./client.ts";

/*
 * The cron runs every minute and anything it does, a poll, a zone filed
 * from the inbox, a revision worked out again because an older one
 * arrived, can change any page, a revision's diff included. So every
 * page may be kept for a minute and no longer; only the zones are
 * fixed.
 *
 * Only answers with this Cache-Control go into Cloudflare's cache: a
 * zone's bytes never change, but whether they are offered may, and that
 * is looked up each time.
 */
export const FRESH = "max-age=60";

/* As much of Cloudflare's rate limiting binding as this uses. */
export interface Limiter {
	limit(o: { key: string }): Promise<{ success: boolean }>;
}

/* As much of the Cache API as this uses. */
export interface PageCache {
	match(key: string): Promise<Response | undefined>;
	put(key: string, r: Response): Promise<void>;
}

/*
 * Answers from the cache, or with make(), if the client is within its
 * limit. The key is the address without its query string, which no page
 * here reads. later() is for work that need not hold up the answer. The
 * site is served without a limiter or a cache if there is none, and if
 * either fails.
 */
export async function front(req: Request, limiter: Limiter | undefined,
    cache: PageCache | undefined, later: (p: Promise<unknown>) => void,
    make: () => Promise<Response>): Promise<Response> {
	const url = new URL(req.url);
	const key = `${url.origin}${url.pathname}`;
	const read = req.method === "GET" || req.method === "HEAD";
	const held = read ? await cache?.match(key).catch(() => undefined) :
	    undefined;
	if (held !== undefined) {
		/*
		 * Cloudflare puts the zone's Browser Cache TTL, four hours,
		 * in place of a shorter max-age in what its cache gives back.
		 */
		const headers = new Headers(held.headers);
		headers.set("cache-control", FRESH);
		return new Response(req.method === "HEAD" ? null : held.body,
		    { status: held.status, headers });
	}
	const ok = await limiter?.limit({ key: clientKey(req.headers
	    .get("cf-connecting-ip")) }).catch(() => ({ success: true }));
	if (ok?.success === false)
		return new Response("Too many requests: try again in a minute\n",
		    { status: 429, headers: { "retry-after": "60",
		    "content-type": "text/plain; charset=utf-8",
		    "cache-control": "no-store" } });
	const r = await make();
	if (cache !== undefined && req.method === "GET" && r.status === 200 &&
	    r.headers.get("cache-control") === FRESH)
		later(cache.put(key, r.clone()).catch(() => {}));
	return r;
}
