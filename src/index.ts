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
 * The Worker: a cron trigger runs every minute, polling on every
 * fifteenth, filing a few zones from the inbox, and working out what
 * changed in anything new; the front page, the themes' pages,
 * each revision's page, the feeds, their text forms for robots, and the
 * archive's files are served from fetch().
 */

import { movedResponse } from "./summary.ts";
import { inboxStep } from "./inbox.ts";
import { canonicalKey, canonicalStep, servedContent } from "./canonical.ts";
import { workersNet } from "./net.ts";
import { deriveStep } from "./derive.ts";
import { gradeStep } from "./confidence.ts";
import { recordsSidecar, type SidecarCopy } from "./sidecar.ts";
import { quiet, share } from "./work.ts";
import { ianaDbStep } from "./ianadb.ts";
import { cymruStep, dnsStep, glueStep, httpLookup, radarStep,
    revisionLookups } from "./nameservers.ts";
import { FEED_ENTRIES, revisionsFeed, tldFeed } from "./feed.ts";
import { coverage, FILLING_MS } from "./coverage.ts";
import { sizePoints } from "./size.ts";
import { signPoints } from "./signing.ts";
import { keyPoints } from "./keys.ts";
import { sourceStats } from "./sources.ts";
import { type Note, notesFor, serialsOf, unmatchedOf } from "./notes.ts";
import { NOTES } from "./notes.data.ts";
import { type Browser, drawPicture, type Picture, picturesFor } from
    "./pictures.ts";
import { summarise, windowDays } from "./compliance.ts";
import { coveragePage, coverageTextPage, CSP, keysPage, keysTextPage,
    type PageData, recordsHeader, type RevisionData, revisionPage,
    revisionText, signPage, signTextPage, sizePage, sizeTextPage,
    type ListedNote, notable, notesPage, notesText, sourcesPage, sourcesTextPage, THEME_PAGES, themeOf } from
    "./page.ts";
import { poll, pollDue, sha256 } from "./poll.ts";
import { SERVERS } from "./servers.ts";
import { type ChangeRow, CloudStore, diffKey, type EventKey, gunzip,
    recordsFile, type Row } from "./store.ts";

interface Env {
	DB: D1Database;
	ARCHIVE: R2Bucket;
	/* A Cloudflare API token that may read Radar, or none (decision 0011). */
	RADAR_TOKEN?: string;
	/* Browser Run, for the feeds' pictures (decision 0015), or none. */
	BROWSER?: Browser;
}

/* A revision's picture for the feeds. */
const PICTURE = /^\/([1-9][0-9]{0,9})\/(tlds|ksk|zsk|ds)\.png$/;

/* The pictures for some of /feed's revisions, by serial. */
async function feedPictures(store: CloudStore, rows: ChangeRow[],
    evs: Map<number, EventKey[]>): Promise<Map<number, Picture[]>> {
	const keyed = rows.filter((r) => r.previous !== null &&
	    (evs.get(r.serial) ?? []).some((e) => e.kind.startsWith("key-")));
	const keys = await store.keysOf(keyed.flatMap((r) =>
	    [r.serial, r.previous as number]));
	return new Map(rows.map((r) => [r.serial, picturesFor(evs.get(r.serial)
	    ?? [], { now: keys.get(r.serial) ?? null,
	    before: r.previous === null ? null : keys.get(r.previous) ?? null })]));
}

/* A picture, kept or drawn now, as a response. */
async function picture(store: CloudStore, browser: Browser | undefined,
    serial: number, which: Picture): Promise<Response> {
	const got = await drawPicture(store, browser, serial, which, Date.now());
	if ("text" in got)
		return new Response(got.text, { status: got.status,
		    headers: headers("text/plain; charset=utf-8") });
	const h = headers("image/png");
	h.set("cache-control", "max-age=31536000, immutable");
	return new Response(got.png, { headers: h });
}


const OBJECT = new RegExp("^/((?:zones/(?:19|20)[0-9]{2}|zones/other|" +
    "quarantine)/[0-9]+(?:-[0-9a-f]{16}|-[0-9a-f]{64})?" +
    "\\.(?:zone|axfr)\\.gz)$");

/* A revision's page, its text, and its full diff. */
/*
 * The cron runs every minute and anything it does, a poll, a zone filed
 * from the inbox, a revision worked out again because an older one
 * arrived, can change any page, a revision's diff included. So every
 * page may be kept for a minute and no longer; only the zones are
 * fixed.
 */
const FRESH = "max-age=60";

/* How long into its minute a scheduled run takes new work. */
const RUN_MS = 45_000;
const REVISION =
    /^\/([1-9][0-9]{0,9})(\.txt|\.diff|\.zone\.gz|\.zone\.gz\.json)?$/;

/* What a theme's page shows, read for that page alone. */
async function themeData(store: CloudStore,
    which: keyof typeof THEME_PAGES):
    Promise<PageData> {
	const now = Date.now();
	const d: PageData = { revisions: [], count: 0, servers: [],
	    problems: [], changes: new Map(), coverage: coverage([], now),
	    size: [], signing: [], keys: [], events: [], said: new Map(),
	    compliance: null, now };
	if (which === "compliance" || which === "") {
		const w = windowDays(now);
		d.compliance = summarise(await store.complianceRows(w[0]), w);
		if (which === "compliance")
			return d;
	}
	if (which === "archive") {
		const [revisions, problems, hist, count, held, filling] =
		    await Promise.all([store.revisions(50), store.problems(10),
		    store.history(), store.count(), store.held(),
		    store.filling(now - FILLING_MS)]);
		d.revisions = revisions.map(page);
		d.changes = await store.changesFor([...new Set(
		    revisions.map((r) => r.serial))]);
		d.servers = SERVERS.map((server) => ({ server,
		    h: hist.get(server.address) }));
		d.problems = problems;
		d.count = count;
		d.coverage = coverage(held, now, filling);
		return d;
	}
	if (which === "events") {
		d.events = await store.recentChanges(FEED_ENTRIES);
		const evs = await store.eventsOf(d.events.filter(notable)
		    .map((c) => c.serial));
		d.said = new Map([...evs].map(([k, v]) => [k, v.map((e) =>
		    e.text)]));
		d.notes = new Map([...evs].map(([k, v]) => [k,
		    notesFor(NOTES, k, v, false)]));
		return d;
	}
	const [stats, held, events] = await Promise.all([store.statRows(),
	    which === "" ? store.held() : [],
	    which === "" ? store.recentChanges(FEED_ENTRIES) : []]);
	d.size = sizePoints(stats);
	d.signing = signPoints(stats);
	d.keys = keyPoints(stats);
	d.coverage = coverage(held, now);
	d.events = events;
	return d;
}

/* Every note, with what it is about that nothing held matches yet. */
async function listNotes(store: CloudStore, notes: Note[]):
    Promise<ListedNote[]> {
	const held = await store.eventsOf([...new Set(notes.flatMap(serialsOf))]);
	return notes.map((note) => ({ note, unmatched: unmatchedOf(note, held) }));
}

/* The pages that are one table, as HTML or as text. */
const TABLED = /^\/(size|dnssec|keys)(\.txt)?$/;

/* One TLD's feed: a label as the root zone has them, lower case. */
const TLD_FEED = /^\/tld\/([a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)\/feed$/;

function page(r: Row) {
	return { serial: r.serial, kind: r.kind, source: r.source,
	    fetchedAt: r.fetched_at, size: r.size, verified: r.verified === 1,
	    checks: r.checks, confidence: r.confidence, agreeing: r.agreeing,
	    content: r.content,
	    detail: r.detail,
	    object: r.origin === "rootchanges" ? r.object : null, quarantined: r.quarantined === 1,
	    sha256: r.sha256 };
}

function sidecarCopy(r: Row): SidecarCopy {
	return { origin: r.origin, dataSource: r.data_source, source: r.source,
	    kind: r.kind, fetchedAt: r.fetched_at, sha256: r.sha256,
	    size: r.size, checks: r.checks, detail: r.detail, zonemd: r.zonemd,
	    anchor: r.anchor, quarantined: r.quarantined === 1,
	    content: r.content, confidence: r.confidence, agreeing: r.agreeing,
	    object: r.origin === "rootchanges" ? r.object : null };
}

function notFound(): Response {
	return new Response("Not found\n", { status: 404,
	    headers: headers("text/plain; charset=utf-8") });
}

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
		const away = movedResponse(url, req.method,
		    headers("text/plain; charset=utf-8"));
		if (away !== null)
			return away;
		const store = new CloudStore(env.DB, env.ARCHIVE);
		const th = themeOf(url.pathname);
		if (th !== null) {
			const h = headers(th.text ? "text/plain; charset=utf-8" :
			    "text/html; charset=utf-8");
			h.set("cache-control", FRESH);
			if (req.method === "HEAD")
				return new Response(null, { headers: h });
			const [html, txt] = THEME_PAGES[th.which];
			const d = await themeData(store, th.which);
			return new Response(th.text ? txt(d) : html(d), { headers: h });
		}
		const rv = REVISION.exec(url.pathname);
		if (rv !== null) {
			const serial = Number(rv[1]);
			if (rv[2] === ".diff") {
				const c = await store.changes(serial);
				if (c === null || c.error !== null || c.previous === null)
					return notFound();
				const o = await store.object(diffKey(serial));
				if (o === null)
					return notFound();
				/* Whole before answering, so a bad object is a 500. */
				let body: Uint8Array;
				try {
					body = await gunzip(new Uint8Array(await o.arrayBuffer()));
				} catch {
					return new Response("The diff could not be read\n",
					    { status: 500,
					    headers: headers("text/plain; charset=utf-8") });
				}
				const h = headers("text/plain; charset=utf-8");
				h.set("cache-control", FRESH);
				return new Response(req.method === "HEAD" ? null : body,
				    { headers: h });
			}
			const copies = await store.copies(serial);
			if (copies.length === 0)
				return notFound();
			const records = servedContent(copies.map((r) => ({
			    content: r.content, confidence: r.confidence,
			    quarantined: r.quarantined === 1,
			    offered: r.derived === 1 })));
			if (rv[2] === ".zone.gz" || rv[2] === ".zone.gz.json") {
				const o = records === null ? null :
				    await store.object(canonicalKey(records));
				if (records === null || o === null)
					return notFound();
				const out = await recordsFile(recordsHeader(serial, records,
				    copies.map(page)), new Uint8Array(await o.arrayBuffer()));
				if (rv[2] === ".zone.gz.json") {
					const [sources, results] = await Promise.all([
					    store.sources(), store.complianceOf(serial)]);
					const h = headers("application/json; charset=utf-8");
					h.set("cache-control", FRESH);
					return new Response(req.method === "HEAD" ? null :
					    recordsSidecar({ serial, records,
					    file: { sha256: await sha256(out), size: out.length },
					    copies: copies.map(sidecarCopy), sources,
					    compliance: results }), { headers: h });
				}
				const h = headers("application/gzip");
				h.set("content-disposition",
				    `attachment; filename="root.${serial}.zone.gz"`);
				/* A copy held with more confidence may yet arrive. */
				h.set("cache-control", FRESH);
				return new Response(req.method === "HEAD" ? null : out,
				    { headers: h });
			}
			const [changes, lines, near, said, checks] = await Promise.all([
				store.changes(serial), store.lines(serial),
				store.neighbours(serial), store.eventsOf([serial]),
				store.complianceOf(serial),
			]);
			const d: RevisionData = { serial, copies: copies.map(page),
			    records, changes, lines,
			    said: (said.get(serial) ?? []).map((e) => e.text),
			    notes: notesFor(NOTES, serial, said.get(serial) ?? [],
			    true),
			    older: near.older, newer: near.newer, checks };
			const text = rv[2] === ".txt";
			const h = headers(text ? "text/plain; charset=utf-8" :
			    "text/html; charset=utf-8");
			h.set("cache-control", FRESH);
			return new Response(req.method === "HEAD" ? null : text ?
			    revisionText(d) : revisionPage(d), { headers: h });
		}
		if (url.pathname === "/coverage" || url.pathname === "/coverage.txt") {
			const now = Date.now();
			const c = coverage(await store.held(), now,
			    await store.filling(now - FILLING_MS));
			const text = url.pathname === "/coverage.txt";
			const h = headers(text ? "text/plain; charset=utf-8" :
			    "text/html; charset=utf-8");
			h.set("cache-control", FRESH);
			return new Response(req.method === "HEAD" ? null : text ?
			    coverageTextPage(c) : coveragePage(c), { headers: h });
		}
		if (url.pathname === "/notes" || url.pathname === "/notes.txt") {
			const text = url.pathname === "/notes.txt";
			const h = headers(text ? "text/plain; charset=utf-8" :
			    "text/html; charset=utf-8");
			h.set("cache-control", FRESH);
			if (req.method === "HEAD")
				return new Response(null, { headers: h });
			const list = await listNotes(store, NOTES);
			return new Response(text ? notesText(list) : notesPage(list),
			    { headers: h });
		}
		if (url.pathname === "/sources" || url.pathname === "/sources.txt") {
			const text = url.pathname === "/sources.txt";
			const h = headers(text ? "text/plain; charset=utf-8" :
			    "text/html; charset=utf-8");
			h.set("cache-control", FRESH);
			if (req.method === "HEAD")
				return new Response(null, { headers: h });
			const [list, held] = await Promise.all([store.sources(),
			    store.sourceHeld()]);
			const s = sourceStats(list, held);
			return new Response(text ? sourcesTextPage(s) : sourcesPage(s),
			    { headers: h });
		}
		const tm = TABLED.exec(url.pathname);
		if (tm !== null) {
			const text = tm[2] === ".txt";
			const h = headers(text ? "text/plain; charset=utf-8" :
			    "text/html; charset=utf-8");
			h.set("cache-control", FRESH);
			if (req.method === "HEAD")
				return new Response(null, { headers: h });
			const rows = await store.statRows();
			return new Response(tm[1] === "size" ? (text ?
			    sizeTextPage(sizePoints(rows)) : sizePage(sizePoints(rows))) :
			    tm[1] === "dnssec" ? (text ?
			    signTextPage(signPoints(rows)) : signPage(signPoints(rows))) :
			    text ? keysTextPage(keyPoints(rows)) :
			    keysPage(keyPoints(rows)), { headers: h });
		}
		if (url.pathname === "/feed") {
			const h = headers("application/atom+xml; charset=utf-8");
			h.set("cache-control", FRESH);
			return new Response(req.method === "HEAD" ? null :
			    await (async () => {
				const rows = await store.feedChanges(FEED_ENTRIES);
				const evs = await store.eventsOf(rows.map((r) =>
				    r.serial));
				const pics = await feedPictures(store, rows, evs);
				return revisionsFeed(rows, (serial) => notesFor(NOTES,
				    serial, evs.get(serial) ?? [], false), (serial) =>
				    pics.get(serial) ?? []);
			    })(), { headers: h });
		}
		const tf = TLD_FEED.exec(url.pathname);
		if (tf !== null) {
			const h = headers("application/atom+xml; charset=utf-8");
			h.set("cache-control", FRESH);
			if (req.method === "HEAD")
				return new Response(null, { headers: h });
			const rows = await store.tldLines(tf[1], FEED_ENTRIES);
			const evs = await store.eventsOf(rows.map((r) => r.serial));
			const mine = (serial: number) => (evs.get(serial) ?? [])
			    .filter((e) => e.tld === tf[1]);
			/* A TLD's events have no keys of the root zone's own. */
			return new Response(tldFeed(tf[1], rows, (serial) =>
			    notesFor(NOTES, serial, mine(serial), false), (serial) =>
			    picturesFor(mine(serial), { now: null, before: null })),
			    { headers: h });
		}
		const pm = PICTURE.exec(url.pathname);
		if (pm !== null) {
			if (req.method === "HEAD")
				return new Response(null, { headers: headers("image/png") });
			return picture(store, env.BROWSER, Number(pm[1]),
			    pm[2] as Picture);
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

	/*
	 * Every minute: a poll every fifteenth, then the inbox, what changed
	 * and the canonical forms in turn, whether or not the poll worked.
	 * With nothing to do, a run costs a few queries.
	 */
	async scheduled(c: ScheduledController, env: Env,
	    ctx: ExecutionContext): Promise<void> {
		const store = new CloudStore(env.DB, env.ARCHIVE);
		/*
		 * After the poll, the inbox, working out what changed, the
		 * canonical forms, the name servers' lookups (decision 0011)
		 * and the daily fetch of IANA's root zone database (decision
		 * 0013) take turns with the time the poll leaves, until 45
		 * seconds into the minute, so that a run is done before the
		 * next begins and two never take the same zone or revision. A
		 * queue that fails drops out of this run alone.
		 */
		const until = c.scheduledTime + RUN_MS;
		ctx.waitUntil((async () => {
			if (pollDue(c.scheduledTime))
				await poll(workersNet, store, Date.now()).catch(() => {});
			const net = httpLookup(env.RADAR_TOKEN);
			/*
			 * A revision we fetched has its name servers looked up
			 * first, for up to half the run, several at once.
			 */
			await revisionLookups(store, net, c.scheduledTime + RUN_MS / 2)
			    .catch(() => 0);
			const at = Date.now();
			await share([inboxStep(store, at), deriveStep(store, at),
			    canonicalStep(store, at), gradeStep(store),
			    glueStep(store, at), dnsStep(store, net, at), cymruStep(store, net, at),
			    radarStep(store, net, at), ianaDbStep(store, (u) => fetch(u,
			    { headers: { "user-agent": "rootchanges",
			    accept: "application/json" } }), at)]
			    .map(quiet), until);
		})());
	},
};
