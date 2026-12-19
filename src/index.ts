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
 * The Worker: a cron trigger polls every fifteen minutes; the front
 * page, its text form for robots, and the archive's files are served
 * from fetch().
 */

import { workersNet } from "./net.ts";
import { CSP, frontPage, textPage } from "./page.ts";
import { poll } from "./poll.ts";
import { SERVERS } from "./servers.ts";
import { CloudStore } from "./store.ts";

interface Env {
	DB: D1Database;
	ARCHIVE: R2Bucket;
}

const OBJECT = new RegExp("^/((?:zones/(?:19|20)[0-9]{2}|zones/other|" +
    "quarantine)/[0-9]+(?:-[0-9a-f]{16}|-[0-9a-f]{64})?" +
    "\\.(?:zone|axfr)\\.gz)$");

function headers(type: string): Headers {
	return new Headers({
		"content-type": type,
		"content-security-policy": CSP,
		"x-content-type-options": "nosniff",
		"referrer-policy": "no-referrer",
		"strict-transport-security": "max-age=31536000",
	});
}

export default {
	async fetch(req: Request, env: Env): Promise<Response> {
		if (req.method !== "GET" && req.method !== "HEAD")
			return new Response("Method not allowed\n", { status: 405,
			    headers: { allow: "GET, HEAD" } });
		const url = new URL(req.url);
		const store = new CloudStore(env.DB, env.ARCHIVE);
		if (url.pathname === "/" || url.pathname === "/llms.txt") {
			const [revisions, problems, hist, count] = await Promise.all([
				store.revisions(50), store.problems(10), store.history(),
				store.count(),
			]);
			const text = url.pathname === "/llms.txt";
			const h = headers(text ? "text/plain; charset=utf-8" :
			    "text/html; charset=utf-8");
			h.set("cache-control", "max-age=60");
			const data = {
				revisions: revisions.map((r) => ({ serial: r.serial,
				    kind: r.kind, source: r.source, fetchedAt: r.fetched_at,
				    size: r.size, verified: r.verified === 1,
				    detail: r.detail, object: r.object,
				    quarantined: r.quarantined === 1 })),
				count,
				servers: SERVERS.map((server) => ({ server,
				    h: hist.get(server.address) })),
				problems, now: Date.now(),
			};
			return new Response(req.method === "HEAD" ? null : text ?
			    textPage(data, url.origin) : frontPage(data),
			    { headers: h });
		}
		const m = OBJECT.exec(url.pathname);
		if (m !== null) {
			const row = await store.byObject(m[1]);
			const obj = row === null ? null : await store.object(m[1]);
			if (row === null || obj === null)
				return new Response("Not found\n", { status: 404,
				    headers: headers("text/plain; charset=utf-8") });
			const h = headers("application/gzip");
			h.set("content-disposition", "attachment; filename=\"" +
			    m[1].replace(/^.*\//, "") + "\"");
			h.set("cache-control", "max-age=31536000, immutable");
			return new Response(req.method === "HEAD" ? null : obj.body,
			    { headers: h });
		}
		if (url.pathname === "/robots.txt")
			return new Response("User-agent: *\nAllow: /\n",
			    { headers: headers("text/plain; charset=utf-8") });
		return new Response("Not found\n", { status: 404,
		    headers: headers("text/plain; charset=utf-8") });
	},

	async scheduled(_c: ScheduledController, env: Env,
	    ctx: ExecutionContext): Promise<void> {
		ctx.waitUntil(poll(workersNet, new CloudStore(env.DB, env.ARCHIVE),
		    Date.now()).then(() => {}));
	},
};
