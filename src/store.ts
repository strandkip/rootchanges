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
 * The archive on Cloudflare: R2 keeps every revision's bytes, gzipped,
 * exactly as received; D1 keeps the index, the servers' history and
 * the recent problems. Nothing here is ever deleted except problems
 * beyond the newest 100 (docs/decisions/0003).
 */

import { type ComplianceRows, LOOKUP_WINDOW, windowDays } from
    "./compliance.ts";
import type { SizeRow } from "./size.ts";
import type { KeyRow } from "./keys.ts";
import type { SourceHeld, SourceRow } from "./sources.ts";
import type { SignRow } from "./signing.ts";
import { type History } from "./servers.ts";
import { type Filling, type Held, NORMAL_SERIAL_SQL, SERIAL_DATE_SQL }
    from "./coverage.ts";
import { type Derived, type DeriveStore, type Kept } from "./derive.ts";
import { type Line } from "./diff.ts";
import { headlineText } from "./events.ts";
import { type Headline } from "./summary.ts";
import { type Revision, type Store } from "./poll.ts";
import { CONFIDENCE_RULE, confidenceOf, grade, type GradeStore } from
    "./confidence.ts";
import { type CanonicalStore, canonicalKey, type Uncanonical } from
    "./canonical.ts";
import { type InboxStore } from "./inbox.ts";
import { GLUE, DNS, type Mapping, type NsStore } from "./nameservers.ts";
import { type IanaStore, type TldDb } from "./ianadb.ts";
import { type PageRows, type PageRowsState, type PageRowsStore } from
    "./pagerows.ts";

/* An event, as a note is matched against it. */
export interface EventKey {
	kind: string;
	tld: string;
	text: string;
}

export const PROBLEMS_KEPT = 100;

export async function gzip(b: Uint8Array): Promise<Uint8Array> {
	const s = new Blob([b.slice()]).stream()
	    .pipeThrough(new CompressionStream("gzip"));
	return new Uint8Array(await new Response(s).arrayBuffer());
}

/*
 * The records served for a serial (decision 0010): the header's comment
 * lines, then the canonical form as kept, gzipped. Two gzip members
 * read as one file, so the kept form need not be unpacked.
 */
export async function recordsFile(header: string, records: Uint8Array):
    Promise<Uint8Array> {
	const head = await gzip(new TextEncoder().encode(header));
	const out = new Uint8Array(head.length + records.length);
	out.set(head);
	out.set(records, head.length);
	return out;
}

/*
 * Where a revision is kept: zones/YEAR/SERIAL.zone.gz or .axfr.gz, the
 * year from the serial's YYYYMMDDNN, or YYMMDD as in 1993 and 1994;
 * a second, different copy of one serial gets its hash in its name, as
 * does anything quarantined.
 */
export function objectKey(rev: Revision, first: boolean,
    quarantined: boolean): string {
	const s = String(rev.serial);
	const year = /^(19|20)[0-9]{6}(?:[0-9]{2})?$/.test(s) ? s.slice(0, 4) :
	    /^[89][0-9]{5}$/.test(s) ? `19${s.slice(0, 2)}` : "other";
	const ext = rev.kind === "zone" ? "zone.gz" : "axfr.gz";
	if (quarantined)
		return `quarantine/${s}-${rev.sha256}.${ext}`;
	return first ? `zones/${year}/${s}.${ext}` :
	    `zones/${year}/${s}-${rev.sha256.slice(0, 16)}.${ext}`;
}

export interface Row {
	serial: number;
	sha256: string;
	kind: string;
	source: string;
	fetched_at: number;
	size: number;
	verified: number;
	detail: string;
	zonemd: string | null;
	anchor: number | null;
	provenance: string;
	object: string;
	quarantined: number;
	origin: string;		/* its source's name, in sources */
	data_source: string;	/* where its collection had it (decision 0008) */
	checks: number;		/* 2 ZONEMD and DNSSEC, 1 DNSSEC alone, 0 none */
	confidence: number;	/* 1, the lowest, to 5 (confidence.ts) */
	agreeing: number;	/* independent copies holding its records */
	content: string | null;	/* its canonical form's digest (decision 0006) */
	derived?: number;	/* from shown: 1 if its terms allow derived data */
}

export async function gunzip(b: Uint8Array): Promise<Uint8Array> {
	const s = new Blob([b.slice()]).stream()
	    .pipeThrough(new DecompressionStream("gzip"));
	return new Uint8Array(await new Response(s).arrayBuffer());
}

/* Gunzips a stream, or gives null once it passes max octets. */
export async function gunzipMax(s: ReadableStream<Uint8Array>, max: number):
    Promise<Uint8Array | null> {
	const parts: Uint8Array[] = [];
	let n = 0;
	const r = s.pipeThrough(new DecompressionStream("gzip")).getReader();
	for (;;) {
		const { done, value } = await r.read();
		if (done)
			break;
		n += value.length;
		if (n > max) {
			await r.cancel();
			return null;
		}
		parts.push(value);
	}
	const out = new Uint8Array(n);
	n = 0;
	for (const p of parts) {
		out.set(p, n);
		n += p.length;
	}
	return out;
}

/* Where a revision's full diff is kept: derived, so not under zones/. */
/* A claim to draw a picture, apart from the pictures (decision 0015). */
const claimKey = (key: string) => key.replace(/^derived\/pictures\//,
    "derived/drawing/");

/* Where the big pages' rows are kept: derived too. */
/* How long pending() goes without looking, if nothing has happened. */
const LOOK_MS = 3_600_000;

const pageRowsKey = (name: string) => `derived/pages/${name}.json`;

export function diffKey(serial: number): string {
	return `derived/diffs/${serial}.diff.gz`;
}

/*
 * Whether the serial in a column is one the feeds offer: those
 * rootchanges fetched itself, as they came. Revisions back-filled from
 * archives are history, not news, and filing them would otherwise fill
 * the feeds with old serials. It looks up that serial alone: serial IN
 * (SELECT serial FROM shown ...) reads every revision held, each time.
 */
const fetched = (column: string) => "EXISTS (SELECT 1 FROM shown f WHERE " +
    `f.serial = ${column} AND f.origin = 'rootchanges')`;

export interface ChangeRow {
	serial: number;
	previous: number | null;
	nearest?: number | null;	/* migration 0026 */
	fetched_at: number;
	computed_at: number;
	tlds: number;
	changed: number;
	apex: number;
	added: number;
	removed: number;
	rrsig_added: number;
	rrsig_removed: number;
	nsec_added: number;
	nsec_removed: number;
	summary: string;
	error: string | null;
	events: number | null;		/* how many; null if not classified */
	headline: string | null;	/* from them, as headlineText */
	compliance: number | null;	/* checks run; null if not yet */
}

/* The source of events worked out from revisions (migration 0016). */
const ROOT_ZONE = "root zone";

/* What a revision's title needs, from its row. */
export function headlineOf(r: ChangeRow): Headline {
	return { serial: r.serial, previous: r.previous,
	    nearest: r.nearest ?? null, changed: r.changed,
	    own: r.apex === 1, signed: r.rrsig_added + r.rrsig_removed > 0,
	    said: r.headline ?? null };
}

/* How many lines go into D1 in one batch. */
const BATCH = 50;

export class CloudStore implements Store, DeriveStore, CanonicalStore,
    InboxStore, NsStore, IanaStore, GradeStore, PageRowsStore {
	private db: D1Database;
	private bucket: R2Bucket;
	private now: () => number;
	/* The newest IANA database, read once a run. */
	private iana: Promise<TldDb | null> | null = null;
	/* Has this run said that the big pages' rows have changed? */
	private changed = false;

	constructor(db: D1Database, bucket: R2Bucket, now = () => Date.now()) {
		this.db = db;
		this.bucket = bucket;
		this.now = now;
	}

	/*
	 * Notes, before the first write of a run that the big pages would
	 * show, that their rows are out of date (src/pagerows.ts). Before, so
	 * that a run cut short has said so.
	 */
	private async noteChange(): Promise<void> {
		if (this.changed)
			return;
		await this.db.prepare("UPDATE page_rows SET changed_at = ?1")
		    .bind(this.now()).run();
		this.changed = true;
	}

	async pageRowsState(): Promise<PageRowsState> {
		const r = await this.db.prepare("SELECT changed_at AS changedAt, " +
		    "made_at AS madeAt, from_day AS \"from\" FROM page_rows")
		    .first<PageRowsState>();
		return r ?? { changedAt: 0, madeAt: 0, from: 0 };
	}

	async pageRowsMade(at: number, from: number): Promise<void> {
		await this.db.prepare("UPDATE page_rows SET made_at = ?1, " +
		    "from_day = ?2").bind(at, from).run();
		this.changed = false;
	}

	async makePageRows<K extends keyof PageRows>(name: K, now: number):
	    Promise<PageRows[K]> {
		const make: { [N in keyof PageRows]: () => Promise<PageRows[N]> } = {
			stats: () => this.statRows(),
			held: async () => ({ held: await this.held(),
			    count: await this.count() }),
			sources: () => this.sourceHeld(),
			compliance: async () => {
				const from = windowDays(now)[0];
				return { from, rows: await this.complianceRows(from) };
			},
		};
		return make[name]();
	}

	async putPageRows<K extends keyof PageRows>(name: K, rows: PageRows[K]):
	    Promise<void> {
		await this.bucket.put(pageRowsKey(name), JSON.stringify(rows), {
		    httpMetadata: { contentType: "application/json" } });
	}

	async getPageRows<K extends keyof PageRows>(name: K):
	    Promise<PageRows[K] | null> {
		const o = await this.bucket.get(pageRowsKey(name));
		return o === null ? null : JSON.parse(new TextDecoder().decode(
		    await o.arrayBuffer())) as PageRows[K];
	}

	/*
	 * The newest serial we have fetched, or hold from any source, usable
	 * or not (so from revisions, not the shown view), with its ZONEMD and
	 * DNSSEC both checked. A copy with less is not enough to say that
	 * the servers are behind.
	 */
	async latest(): Promise<number | null> {
		const r = await this.db.prepare("SELECT max(serial) AS s FROM " +
		    "revisions WHERE quarantined = 0 AND (origin = " +
		    "'rootchanges' OR checks = 2)").first<{ s: number | null }>();
		return r?.s ?? null;
	}

	async history(): Promise<Map<string, History>> {
		const { results } = await this.db.prepare("SELECT * FROM servers")
		    .all<{ address: string; last_ok: number | null;
		    last_fail: number | null; last_error: string | null;
		    last_serial: number | null }>();
		const m = new Map<string, History>();
		for (const r of results)
			m.set(r.address, { lastOk: r.last_ok ?? undefined,
			    lastFail: r.last_fail ?? undefined,
			    lastError: r.last_error ?? undefined,
			    lastSerial: r.last_serial ?? undefined });
		return m;
	}

	async noteServer(address: string, ok: boolean, at: number,
	    serial: number | null, error: string | null): Promise<void> {
		if (ok)
			await this.db.prepare("INSERT INTO servers (address, last_ok, " +
			    "last_serial) VALUES (?1, ?2, ?3) ON CONFLICT (address) " +
			    "DO UPDATE SET last_ok = ?2, last_serial = " +
			    "coalesce(?3, last_serial)").bind(address, at, serial).run();
		else
			await this.db.prepare("INSERT INTO servers (address, " +
			    "last_fail, last_error) VALUES (?1, ?2, ?3) ON CONFLICT " +
			    "(address) DO UPDATE SET last_fail = ?2, last_error = ?3")
			    .bind(address, at, error).run();
	}

	private async put(rev: Revision, body: Uint8Array,
	    quarantined: boolean): Promise<void> {
		const seen = await this.db.prepare("SELECT sha256 FROM revisions " +
		    "WHERE serial = ?1").bind(rev.serial).all<{ sha256: string }>();
		if (seen.results.some((r) => r.sha256 === rev.sha256))
			return;
		/*
		 * Never over another object: a revision is never rewritten. Two
		 * runs filing copies of one serial at once could both take it to
		 * be the first, so each object is written only if its name is
		 * free. A name already holding these same bytes, from a run that
		 * stopped before its row, or from the other run, is used as it
		 * is; a first copy's name holding other bytes means another copy
		 * came first, so this one gets its hash in its name.
		 */
		await this.noteChange();
		const gz = await gzip(body);
		const options = {
			httpMetadata: { contentType: "application/gzip" },
			customMetadata: {
				serial: String(rev.serial), sha256: rev.sha256,
				kind: rev.kind, source: rev.source,
				fetchedAt: String(rev.fetchedAt), size: String(rev.size),
				verified: String(rev.verified), checks: String(rev.checks),
				detail: rev.detail,
				zonemd: rev.zonemd ?? "", anchor: String(rev.anchor ?? ""),
				provenance: rev.provenance, origin: rev.origin,
				dataSource: rev.dataSource,
			},
			onlyIf: new Headers({ "if-none-match": "*" }),
		};
		const written = async (k: string) =>
		    await this.bucket.put(k, gz, options) !== null ||
		    (await this.bucket.head(k))?.customMetadata?.sha256 ===
		    rev.sha256;
		let key = objectKey(rev, seen.results.length === 0, quarantined);
		if (!await written(key)) {
			key = objectKey(rev, false, quarantined);
			if (!await written(key))
				throw new Error(`${key} holds other bytes`);
		}
		/*
		 * Graded as if alone, which is what its records being unknown
		 * makes it, but marked as graded by no rule, so that it is
		 * graded with its serial's other copies even if its records are
		 * never worked out (decision 0014).
		 */
		await this.db.prepare("INSERT OR IGNORE INTO revisions (serial, " +
		    "sha256, kind, source, fetched_at, size, verified, detail, zonemd, " +
		    "anchor, provenance, object, quarantined, origin, checks, " +
		    "confidence, filed_at, data_source, agreeing, graded) VALUES " +
		    "(?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, " +
		    "?15, ?16, ?17, ?18, ?19, ?20)")
		    .bind(rev.serial, rev.sha256, rev.kind, rev.source,
		    rev.fetchedAt, rev.size, rev.verified ? 1 : 0, rev.detail,
		    rev.zonemd, rev.anchor, rev.provenance, key,
		    quarantined ? 1 : 0, rev.origin, rev.checks,
		    confidenceOf(rev.checks, quarantined ? 0 : 1, quarantined),
		    this.now(), rev.dataSource, quarantined ? 0 : 1, 0).run();
	}

	save(rev: Revision, body: Uint8Array): Promise<void> {
		return this.put(rev, body, false);
	}

	quarantine(rev: Revision, body: Uint8Array): Promise<void> {
		return this.put(rev, body, true);
	}

	async problem(at: number, text: string): Promise<void> {
		await this.db.batch([
			this.db.prepare("INSERT INTO problems (at, text) VALUES (?1, ?2)")
			    .bind(at, text.slice(0, 2000)),
			this.db.prepare("DELETE FROM problems WHERE id <= (SELECT max(id) " +
			    "FROM problems) - ?1").bind(PROBLEMS_KEPT),
		]);
	}

	async revisions(limit: number): Promise<Row[]> {
		const { results } = await this.db.prepare("SELECT * FROM shown " +
		    "ORDER BY serial DESC, fetched_at DESC LIMIT ?1").bind(limit)
		    .all<Row>();
		return results;
	}

	async count(): Promise<number> {
		const r = await this.db.prepare("SELECT count(*) AS n FROM " +
		    "shown WHERE quarantined = 0").first<{ n: number }>();
		return r?.n ?? 0;
	}

	async problems(limit: number): Promise<{ at: number; text: string }[]> {
		const { results } = await this.db.prepare("SELECT at, text FROM " +
		    "problems ORDER BY id DESC LIMIT ?1").bind(limit)
		    .all<{ at: number; text: string }>();
		return results;
	}

	async object(key: string): Promise<R2ObjectBody | null> {
		return this.bucket.get(key);
	}

	async byObject(key: string): Promise<Row | null> {
		/* Only our own fetches are offered as received (decision 0010). */
		/* By the serial that its name begins with, which has an index. */
		const serial = /\/([0-9]+)[^/]*$/.exec(key);
		if (serial === null)
			return null;
		return this.db.prepare("SELECT * FROM shown WHERE serial = ?2 " +
		    "AND object = ?1 AND origin = 'rootchanges'")
		    .bind(key, Number(serial[1])).first<Row>();
	}

	/*
	 * A serial's checked copy: if there are two, the first fetched. The
	 * root's serials are dates and will not wrap, so they order as
	 * numbers. Only revisions that may be shown are worked out, since
	 * what is worked out is shown.
	 */
	/*
	 * Also pending again, once: a revision worked out before the
	 * window for its glue's lookups closed, from when lookups began,
	 * so that its glue is checked against them (decision 0013); and,
	 * once, a revision whose own lookups were all made after it was
	 * worked out.
	 *
	 * Finding that there are none reads every revision, and this runs
	 * every minute, so having found none it does not look again until
	 * something has happened that could make one, which triggers count
	 * (migration 0033), or for an hour, since time can too: a window
	 * closes. The count is taken first, so that what happens meanwhile
	 * is not missed.
	 */
	async pending(limit: number): Promise<Kept[]> {
		const look = await this.db.prepare("SELECT changes, seen, " +
		    "looked_at AS at FROM look").first<{ changes: number;
		    seen: number; at: number }>();
		const since = this.now() - (look?.at ?? 0);
		if (look && look.changes === look.seen && since >= 0 &&
		    since < LOOK_MS)
			return [];
		/*
		 * The serials first, and only then, for those, the preferred copy:
		 * the preferred view sorts every revision held when it is not
		 * given serials, and this runs every minute.
		 */
		const due = await this.db.prepare("SELECT serial FROM (SELECT " +
		    "r.serial FROM shown r WHERE r.quarantined = 0 AND NOT EXISTS " +
		    "(SELECT 1 FROM changes c WHERE c.serial = r.serial) UNION " +
		    "SELECT c.serial FROM changes c LEFT JOIN stats s ON s.serial " +
		    "= c.serial WHERE " +
		    "(s.serial IS NULL OR s.keys IS NULL OR c.events IS NULL OR " +
		    "c.compliance IS NULL OR (c.computed_at < c.fetched_at + ?2 " +
		    "AND ?3 >= c.fetched_at + ?2 AND c.fetched_at >= (SELECT " +
		    "min(at) FROM dns_lookups) - ?2) OR (EXISTS (SELECT 1 FROM " +
		    "dns_lookups l WHERE l.serial = c.serial AND l.at > " +
		    "c.computed_at) AND NOT EXISTS (SELECT 1 FROM ns_due n WHERE " +
		    "n.serial = c.serial))) AND c.error IS NULL AND EXISTS (SELECT " +
		    "1 FROM shown x WHERE x.serial = c.serial AND x.quarantined = " +
		    "0)) ORDER BY serial DESC LIMIT ?1").bind(limit, LOOKUP_WINDOW,
		    this.now()).all<{ serial: number }>();
		if (due.results.length === 0) {
			if (look)
				await this.db.prepare("UPDATE look SET seen = ?1, " +
				    "looked_at = ?2").bind(look.changes, this.now())
				    .run();
			return [];
		}
		const rows = await this.db.batch<Kept>(due.results.map((d) =>
		    this.db.prepare("SELECT r.serial, r.kind, r.object, " +
		    "r.fetched_at AS fetchedAt, r.origin, r.checks, (SELECT " +
		    "min(coalesce(a.filed_at, CASE WHEN a.origin = 'rootchanges' " +
		    "THEN a.fetched_at END)) FROM shown a WHERE a.serial = ?1) AS " +
		    "found FROM preferred r WHERE r.serial = ?1").bind(d.serial)));
		return rows.flatMap((r) => r.results);
	}

	/*
	 * What the DNS said each name server's addresses were just after a
	 * revision: the answered lookups made for it, if any were, or else
	 * the first answered lookup of each name in the window after at.
	 */
	async lookupsFor(serial: number, at: number):
	    Promise<Map<string, string[]>> {
		const made = await this.db.prepare("SELECT 1 FROM dns_lookups " +
		    "WHERE serial = ?1 LIMIT 1").bind(serial).first();
		const { results } = await (made !== null ? this.db.prepare(
		    "SELECT name, addresses FROM dns_lookups WHERE serial = ?1 AND " +
		    "answered = 1 ORDER BY at DESC").bind(serial) : this.db.prepare(
		    "SELECT name, addresses " +
		    "FROM dns_lookups WHERE answered = 1 AND at >= ?1 AND at < ?2 " +
		    "ORDER BY at DESC").bind(at, at + LOOKUP_WINDOW))
		    .all<{ name: string, addresses: string }>();
		/* Newest first, so that each name's first lookup is set last. */
		return new Map(results.map((r) => [r.name,
		    JSON.parse(r.addresses) as string[]]));
	}

	async before(serial: number): Promise<Kept | null> {
		return this.preferred(await this.beside(serial, "<"));
	}

	/*
	 * The nearest serial held either side of one, among those the
	 * preferred view has. It walks the index from serial, and stops at
	 * the first, where a min() or max() of the view reads all of it.
	 */
	private async beside(serial: number, side: "<" | ">"):
	    Promise<number | null> {
		return this.db.prepare("SELECT serial FROM shown WHERE " +
		    `quarantined = 0 AND serial ${side} ?1 ORDER BY serial ` +
		    (side === "<" ? "DESC " : "") + "LIMIT 1").bind(serial)
		    .first<number>("serial");
	}

	/* A serial's preferred copy. */
	private async preferred(serial: number | null): Promise<Kept | null> {
		if (serial === null)
			return null;
		return this.db.prepare("SELECT serial, kind, object, fetched_at AS " +
		    "fetchedAt, origin, checks FROM preferred WHERE serial = ?1")
		    .bind(serial).first<Kept>();
	}

	/* From every source, held ones too, so that copies can be compared. */
	async uncanonical(limit: number): Promise<Uncanonical[]> {
		const { results } = await this.db.prepare("SELECT serial, sha256, " +
		    "kind, object FROM revisions WHERE content IS NULL ORDER BY " +
		    "serial, fetched_at LIMIT ?1").bind(limit).all<Uncanonical>();
		return results;
	}

	async putCanonical(content: string, text: Uint8Array): Promise<void> {
		const key = canonicalKey(content);
		if (await this.bucket.head(key) !== null)
			return;
		await this.bucket.put(key, await gzip(text), {
			httpMetadata: { contentType: "application/gzip" },
			customMetadata: { content },
		});
	}

	/*
	 * A copy's records are known now, so every copy of its serial is
	 * graded again: they may agree with it (decision 0014).
	 */
	async setContent(serial: number, sha256: string, content: string):
	    Promise<void> {
		await this.db.prepare("UPDATE revisions SET content = ?3 WHERE " +
		    "serial = ?1 AND sha256 = ?2").bind(serial, sha256, content)
		    .run();
		await this.regrade(serial);
	}

	/*
	 * Grades every copy of a serial by the rule in confidence.ts, from
	 * the evidence kept with each: its checks, its records, and where
	 * it came from. Only copies from usable sources vouch for others
	 * (decision 0005).
	 */
	async regrade(serial: number): Promise<void> {
		const { results } = await this.db.prepare("SELECT r.sha256, " +
		    "r.origin, r.data_source, r.checks, r.quarantined, r.content, " +
		    "coalesce(s.usable, 0) AS usable FROM revisions r LEFT JOIN " +
		    "sources s ON s.name = r.origin WHERE r.serial = ?1")
		    .bind(serial).all<{ sha256: string; origin: string;
		    data_source: string; checks: number; quarantined: number;
		    content: string | null; usable: number }>();
		const g = grade(results.map((r) => ({ origin: r.origin,
		    dataSource: r.data_source, checks: r.checks,
		    quarantined: r.quarantined === 1, content: r.content,
		    counts: r.usable === 1 })));
		if (results.length === 0)
			return;
		await this.noteChange();
		await this.db.batch(results.map((r, i) => this.db.prepare(
		    "UPDATE revisions SET confidence = ?3, agreeing = ?4, " +
		    "graded = ?5 WHERE serial = ?1 AND sha256 = ?2").bind(serial,
		    r.sha256, g[i].confidence, g[i].agreeing, CONFIDENCE_RULE)));
	}

	/* Serials with a copy graded by an older rule, newest first. */
	async ungraded(limit: number): Promise<number[]> {
		const { results } = await this.db.prepare("SELECT DISTINCT serial " +
		    "FROM revisions INDEXED BY revisions_graded WHERE graded < ?1 " +
		    "ORDER BY serial DESC LIMIT ?2")
		    .bind(CONFIDENCE_RULE, limit).all<{ serial: number }>();
		return results.map((r) => r.serial);
	}

	/*
	 * Each collection's sidecars, oldest name first, taken from each
	 * collection in turn, so that one with a long queue holds up no
	 * other (Joe, 20 December 2026). One list of each collection's
	 * first thousand keys is enough: R2 lists in key order, so those are
	 * its oldest names, and a run files ten at most. Collections are
	 * rows in sources, a handful, so one list a collection stays well
	 * inside a run's subrequests.
	 */
	/* Name servers and their addresses (decision 0011). */
	async ianaAskedAt(): Promise<number | null> {
		const r = await this.db.prepare("SELECT at FROM iana_asked")
		    .first<{ at: number }>();
		return r?.at ?? null;
	}

	async noteIanaAsked(at: number, error: string | null): Promise<void> {
		await this.db.prepare("INSERT INTO iana_asked (id, at, error) " +
		    "VALUES (1, ?1, ?2) ON CONFLICT (id) DO UPDATE SET at = ?1, " +
		    "error = ?2").bind(at, error).run();
	}

	ianaDb(): Promise<TldDb | null> {
		this.iana ??= (async () => {
			const g = await this.db.prepare("SELECT max(generated) AS g " +
			    "FROM iana_db").first<{ g: number | null }>();
			if (g?.g === null || g?.g === undefined)
				return null;
			const { results } = await this.db.prepare("SELECT name, " +
			    "status, type FROM iana_tlds ORDER BY name")
			    .all<{ name: string, status: string, type: string }>();
			return { generated: g.g, tlds: results };
		})();
		return this.iana;
	}

	/*
	 * A new version replaces the TLDs held, and the revisions from the
	 * last version's date on are checked again, since it may judge them
	 * differently; with none before, every revision is.
	 */
	async saveIanaDb(db: TldDb, bytes: Uint8Array, at: number):
	    Promise<void> {
		/*
		 * The key comes from the version alone, so that a retry after
		 * the batch below fails writes the same object again, and none
		 * is left without its row. Keep it so.
		 */
		const object = "references/iana/tlds-" +
		    new Date(db.generated).toISOString().replace(/[-:]/g, "")
		    .replace(/\.\d+Z$/, "Z") + ".json.gz";
		await this.bucket.put(object, await gzip(bytes), {
			httpMetadata: { contentType: "application/gzip" },
			customMetadata: { url: "https://data.iana.org/TLD/v1/tlds.json",
			    fetchedAt: String(at), generated: String(db.generated) },
		});
		const prev = await this.db.prepare("SELECT max(generated) AS g " +
		    "FROM iana_db").first<{ g: number | null }>();
		const stmts = [
			this.db.prepare("DELETE FROM iana_tlds"),
			/* As one statement: a query each would be too many. */
			this.db.prepare("INSERT INTO iana_tlds (name, status, type) " +
			    "SELECT json_extract(value, '$[0]'), json_extract(value, " +
			    "'$[1]'), json_extract(value, '$[2]') FROM json_each(?1)")
			    .bind(JSON.stringify(db.tlds.map((t) => [t.name, t.status,
			    t.type]))),
			this.db.prepare("INSERT OR REPLACE INTO iana_db (generated, " +
			    "fetched_at, object, tlds) VALUES (?1, ?2, ?3, ?4)")
			    .bind(db.generated, at, object, db.tlds.length),
			this.db.prepare("UPDATE changes SET compliance = NULL WHERE " +
			    "compliance > 0 AND fetched_at >= ?1")
			    .bind(prev?.g ?? 0),
		];
		/* One batch, so that no run sees half a list. */
		await this.db.batch(stmts);
		this.iana = Promise.resolve(db);
	}

	async unrecordedNewest(): Promise<Kept | null> {
		const newest = await this.beside(Number.MAX_SAFE_INTEGER, "<");
		if (newest === null || await this.db.prepare("SELECT 1 AS x FROM " +
		    "ns_recorded WHERE serial = ?1").bind(newest).first() !== null)
			return null;
		return this.preferred(newest);
	}

	async recordGlue(serial: number, at: number, names: string[],
	    glue: [string, string][], queue = false): Promise<void> {
		const stmts = [
			...(queue ? names.map((n) => this.db.prepare("INSERT OR " +
			    "IGNORE INTO ns_due (serial, name) VALUES (?1, ?2)")
			    .bind(serial, n)) : []),
			...names.map((n) => this.db.prepare("INSERT INTO ns_names " +
			    "(name, first_serial, last_serial) VALUES (?1, ?2, ?2) " +
			    "ON CONFLICT (name) DO UPDATE SET last_serial = " +
			    "max(last_serial, excluded.last_serial)").bind(n, serial)),
			...glue.map(([n, a]) => this.upsertAddress(n, a, GLUE,
			    `revision ${serial}`, at)),
			this.db.prepare("INSERT OR IGNORE INTO ns_recorded (serial, at) " +
			    "VALUES (?1, ?2)").bind(serial, at),
		];
		for (let i = 0; i < stmts.length; i += BATCH)
			await this.db.batch(stmts.slice(i, i + BATCH));
	}

	private upsertAddress(name: string, address: string, provenance: string,
	    detail: string, at: number): D1PreparedStatement {
		return this.db.prepare("INSERT INTO ns_addresses (name, address, " +
		    "provenance, detail, first_seen, last_seen) VALUES (?1, ?2, ?3, " +
		    "?4, ?5, ?5) ON CONFLICT (name, address, provenance) DO UPDATE " +
		    "SET detail = excluded.detail, last_seen = " +
		    "max(last_seen, excluded.last_seen)")
		    .bind(name, address, provenance, detail, at);
	}

	async namesDue(before: number, limit: number): Promise<string[]> {
		const { results } = await this.db.prepare("SELECT name FROM " +
		    "ns_names WHERE last_serial = (SELECT max(serial) FROM " +
		    "ns_recorded) AND (checked_at IS NULL OR checked_at < ?1) " +
		    "ORDER BY checked_at IS NOT NULL, checked_at, name LIMIT ?2")
		    .bind(before, limit).all<{ name: string }>();
		return results.map((r) => r.name);
	}

	async revisionNamesDue(limit: number):
	    Promise<{ serial: number; name: string }[]> {
		const { results } = await this.db.prepare("SELECT serial, name " +
		    "FROM ns_due ORDER BY serial DESC, name LIMIT ?1").bind(limit)
		    .all<{ serial: number; name: string }>();
		return results;
	}

	async recordDns(name: string, at: number, addresses: string[],
	    detail: string, answered: boolean, serial?: number): Promise<void> {
		await this.db.batch([
			this.db.prepare("UPDATE ns_names SET checked_at = ?2 WHERE " +
			    "name = ?1").bind(name, at),
			this.db.prepare("INSERT OR REPLACE INTO dns_lookups (name, at, " +
			    "answered, addresses, serial) VALUES (?1, ?2, ?3, ?4, ?5)")
			    .bind(name, at, answered ? 1 : 0,
			    JSON.stringify([...addresses].sort()), serial ?? null),
			...(serial === undefined ? [] : [this.db.prepare("DELETE FROM " +
			    "ns_due WHERE serial = ?1 AND name = ?2").bind(serial,
			    name)]),
			...addresses.map((a) => this.upsertAddress(name, a, DNS,
			    detail, at)),
		]);
	}

	/*
	 * Addresses seen in the last two days, glue or DNS, that source has
	 * not been asked about since before, the never asked first.
	 */
	async addressesDue(source: string, before: number, limit: number):
	    Promise<string[]> {
		const { results } = await this.db.prepare("SELECT a.address FROM " +
		    "(SELECT DISTINCT address FROM ns_addresses WHERE last_seen >= " +
		    "?3) a LEFT JOIN origin_checks c ON c.address = a.address AND " +
		    "c.source = ?1 WHERE c.checked_at IS NULL OR c.checked_at < ?2 " +
		    "ORDER BY c.checked_at IS NOT NULL, c.checked_at, a.address " +
		    "LIMIT ?4").bind(source, before, before - 86_400_000, limit)
		    .all<{ address: string }>();
		return results.map((r) => r.address);
	}

	async recordOrigins(address: string, source: string, at: number,
	    mappings: Mapping[]): Promise<void> {
		await this.db.batch([
			this.db.prepare("INSERT INTO origin_checks (address, source, " +
			    "checked_at) VALUES (?1, ?2, ?3) ON CONFLICT (address, " +
			    "source) DO UPDATE SET checked_at = excluded.checked_at")
			    .bind(address, source, at),
			...mappings.map((m) => this.db.prepare("INSERT INTO origin_asns " +
			    "(address, source, prefix, asn, first_seen, last_seen) " +
			    "VALUES (?1, ?2, ?3, ?4, ?5, ?5) ON CONFLICT (address, " +
			    "source, prefix, asn) DO UPDATE SET last_seen = " +
			    "max(last_seen, excluded.last_seen)")
			    .bind(address, source, m.prefix, m.asn, at)),
		]);
	}

	async inbox(limit: number): Promise<string[]> {
		const top = await this.bucket.list({ prefix: "inbox/",
		    delimiter: "/" });
		const queues = await Promise.all([...top.delimitedPrefixes].sort()
		    .map(async (prefix) => (await this.bucket.list({ prefix,
		    limit: 1000 })).objects.map((o) => o.key)
		    .filter((k) => k.endsWith(".json")).sort()));
		const keys: string[] = [];
		for (let i = 0; keys.length < limit; i++) {
			const round = queues.filter((q) => i < q.length);
			if (round.length === 0)
				break;
			for (const q of round)
				if (keys.length < limit)
					keys.push(q[i]);
		}
		return keys;
	}

	async inboxRead(key: string, max: number): Promise<Uint8Array | null> {
		const o = await this.bucket.get(key);
		if (o === null)
			return null;
		if (!key.endsWith(".gz"))
			return o.size > max ? null : new Uint8Array(await o.arrayBuffer());
		return gunzipMax(o.body, max);
	}

	async inboxRemove(keys: string[]): Promise<void> {
		await this.bucket.delete(keys);
	}

	async begin(item: string): Promise<number> {
		const r = await this.db.prepare("INSERT INTO tries (item, n) " +
		    "VALUES (?1, 1) ON CONFLICT (item) DO UPDATE SET n = n + 1 " +
		    "RETURNING n").bind(item).first<{ n: number }>();
		return r?.n ?? 1;
	}

	async finish(item: string): Promise<void> {
		await this.db.prepare("DELETE FROM tries WHERE item = ?1")
		    .bind(item).run();
	}

	async isSource(origin: string): Promise<boolean> {
		return await this.db.prepare("SELECT 1 AS x FROM sources WHERE " +
		    "name = ?1").bind(origin).first() !== null;
	}

	async hasContent(origin: string, dataSource: string, serial: number,
	    content: string): Promise<boolean> {
		return await this.db.prepare("SELECT 1 AS x FROM revisions WHERE " +
		    "origin = ?1 AND data_source = ?2 AND serial = ?3 AND " +
		    "content = ?4").bind(origin, dataSource, serial, content)
		    .first() !== null;
	}

	async rederiveAfter(serial: number): Promise<void> {
		const next = await this.beside(serial, ">");
		if (next === null)
			return;
		await this.db.batch(["changes", "tld_changes"].map((t) =>
		    this.db.prepare(`DELETE FROM ${t} WHERE serial = ?1`)
		    .bind(next)));
	}

	async read(object: string): Promise<Uint8Array | null> {
		const o = await this.bucket.get(object);
		if (o === null)
			return null;
		return gunzip(new Uint8Array(await o.arrayBuffer()));
	}

	async saveDerived(d: Derived, at: number): Promise<void> {
		const c = d.changes;
		await this.noteChange();
		if (d.full !== null)
			await this.bucket.put(diffKey(c.serial),
			    await gzip(new TextEncoder().encode(d.full)),
			    { httpMetadata: { contentType: "application/gzip" } });
		const stmts = [
			this.db.prepare("DELETE FROM tld_changes WHERE serial = ?1")
			    .bind(c.serial),
			...c.lines.map((l, i) => this.db.prepare("INSERT INTO " +
			    "tld_changes (tld, serial, ord, text) VALUES (?1, ?2, ?3, ?4)")
			    .bind(l.tld, c.serial, i, l.text)),
			this.db.prepare("DELETE FROM events WHERE source = ?1 AND " +
			    "serial = ?2").bind(ROOT_ZONE, c.serial),
			...c.events.map((e, i) => this.db.prepare("INSERT INTO " +
			    "events (at, found, source, serial, ord, tld, kind, text, " +
			    "short) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9)")
			    .bind(c.fetchedAt, c.found ?? null, ROOT_ZONE, c.serial, i,
			    e.tld, e.kind, e.text, e.short)),
			this.db.prepare("DELETE FROM compliance WHERE serial = ?1")
			    .bind(c.serial),
			...d.compliance.map((r) => this.db.prepare("INSERT INTO " +
			    "compliance (serial, \"check\", verdict, detail) VALUES " +
			    "(?1, ?2, ?3, ?4)").bind(c.serial, r.check, r.verdict,
			    r.detail)),
		];
		const s = d.stats;
		if (s !== null)
			stmts.push(this.db.prepare("INSERT OR REPLACE INTO stats " +
			    "(serial, tlds, cc, generic, special, test, idn, signed, " +
			    "algorithms, digests, keys) VALUES (?1, ?2, ?3, ?4, ?5, ?6, " +
			    "?7, ?8, ?9, ?10, ?11)").bind(s.serial, s.tlds, s.kinds.cc,
			    s.kinds.generic, s.kinds.special, s.kinds.test, s.idn, s.signed,
			    JSON.stringify(s.algorithms), JSON.stringify(s.digests),
			    JSON.stringify(s.keys)));
		for (let i = 0; i < stmts.length; i += BATCH)
			await this.db.batch(stmts.slice(i, i + BATCH));
		/* The row last, so that a run cut short is done again. */
		await this.db.prepare("INSERT OR REPLACE INTO changes (serial, " +
		    "previous, fetched_at, computed_at, tlds, changed, apex, added, " +
		    "removed, rrsig_added, rrsig_removed, nsec_added, nsec_removed, " +
		    "summary, error, events, headline, compliance, nearest) VALUES " +
		    "(?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, " +
		    "?15, ?16, ?17, ?18, ?19)")
		    .bind(c.serial, c.previous,
		    c.fetchedAt, at, c.tlds,
		    c.lines.filter((l) => l.tld !== ".").length,
		    c.lines.some((l) => l.tld === ".") ? 1 : 0, d.added, d.removed,
		    c.rrsig.added, c.rrsig.removed, c.nsec.added, c.nsec.removed,
		    d.summary, d.error, c.events.length,
		    headlineText(c.events), d.compliance.length,
		    c.nearest ?? null).run();
	}

	async changes(serial: number): Promise<ChangeRow | null> {
		return this.db.prepare("SELECT * FROM changes WHERE serial = ?1 " +
		    "AND EXISTS (SELECT 1 FROM shown WHERE serial = ?1)")
		    .bind(serial).first<ChangeRow>();
	}

	async changesFor(serials: number[]): Promise<Map<number, ChangeRow>> {
		if (serials.length === 0)
			return new Map();
		const { results } = await this.db.prepare("SELECT * FROM changes " +
		    `WHERE serial IN (${serials.map((_, i) => `?${i + 1}`).join(",")}) ` +
		    "AND EXISTS (SELECT 1 FROM shown s WHERE s.serial = " +
		    "changes.serial)")
		    .bind(...serials).all<ChangeRow>();
		return new Map(results.map((r) => [r.serial, r]));
	}

	async recentChanges(limit: number): Promise<ChangeRow[]> {
		const { results } = await this.db.prepare("SELECT * FROM changes " +
		    "WHERE error IS NULL AND " + fetched("changes.serial") +
		    " ORDER BY serial DESC LIMIT ?1").bind(limit)
		    .all<ChangeRow>();
		return results;
	}

	/*
	 * The newest of our own revisions with something to say, for /feed
	 * (decision 0015): those with events, as `notable` in page.ts has
	 * it, so never a baseline or one that only signatures changed.
	 */
	async feedChanges(limit: number): Promise<ChangeRow[]> {
		const { results } = await this.db.prepare("SELECT * FROM changes " +
		    "WHERE error IS NULL AND previous IS NOT NULL AND (events > 0 " +
		    "OR (events IS NULL AND (changed > 0 OR apex = 1))) AND " +
		    fetched("changes.serial") + " ORDER BY serial DESC LIMIT ?1")
		    .bind(limit).all<ChangeRow>();
		return results;
	}

	/* One of /feed's revisions, if it is one, for its pictures. */
	async feedChange(serial: number): Promise<ChangeRow | null> {
		return this.db.prepare("SELECT * FROM changes WHERE serial = ?1 " +
		    "AND error IS NULL AND previous IS NOT NULL AND (events > 0 " +
		    "OR (events IS NULL AND (changed > 0 OR apex = 1))) AND " +
		    fetched("changes.serial")).bind(serial).first<ChangeRow>();
	}

	/* The apex keys worked out for some revisions, for pictures. */
	async keysOf(serials: number[]): Promise<Map<number, KeyRow>> {
		const m = new Map<number, KeyRow>();
		for (let i = 0; i < serials.length; i += BATCH) {
			const some = serials.slice(i, i + BATCH);
			const { results } = await this.db.prepare("SELECT serial, " +
			    "keys FROM stats WHERE serial IN (" + some.map((_, j) =>
			    `?${j + 1}`).join(",") + ")").bind(...some).all<KeyRow>();
			for (const r of results)
				m.set(r.serial, r);
		}
		return m;
	}

	/*
	 * A claim to draw a picture, made if there is none, or taken over
	 * once older than hold, from a drawing that never finished. Both
	 * are conditional puts, so of requests racing for it one wins.
	 */
	async claimPicture(key: string, now: number, hold: number):
	    Promise<boolean> {
		const claim = claimKey(key);
		if (await this.bucket.put(claim, String(now), { onlyIf:
		    new Headers({ "if-none-match": "*" }) }) !== null)
			return true;
		const held = await this.bucket.get(claim);
		if (held === null || now - Number(new TextDecoder().decode(
		    await held.arrayBuffer())) < hold)
			return false;
		return await this.bucket.put(claim, String(now), { onlyIf:
		    new Headers({ "if-match": held.etag }) }) !== null;
	}

	/* The claim given up, the drawing done or failed. */
	async releasePicture(key: string): Promise<void> {
		await this.bucket.delete(claimKey(key));
	}

	/* A picture, once rendered (decision 0015). */
	async putPicture(key: string, png: ArrayBuffer): Promise<void> {
		await this.bucket.put(key, png, {
		    httpMetadata: { contentType: "image/png" } });
	}

	/* Each check's results across the revisions shown (decision 0013). */
	/*
	 * Compliance, for the revisions shown: each check's verdicts by day
	 * from the day from (YYYYMMDD), the revisions held each such day,
	 * the newest revision's results, the span of inconsistent ones, and
	 * how many revisions have been checked so far. to, a normal serial,
	 * bounds the verdicts by day and the revisions held, which are all a
	 * picture draws; the newest results, the spans and the progress are
	 * as of now whatever it is.
	 */
	async complianceRows(from: number, to?: number):
	    Promise<ComplianceRows> {
		const shown = "serial IN (SELECT serial FROM shown WHERE " +
		    "quarantined = 0)";
		/*
		 * From the first normal serial of that day. The bound on the
		 * serial itself, which YYYYMMDD serials pass, lets SQLite use
		 * the index on it.
		 */
		const since = from * 100;
		const after = `(serial >= ?1 OR serial < 100000000) AND ` +
		    `${NORMAL_SERIAL_SQL} >= ?1` + (to === undefined ? "" :
		    ` AND ${NORMAL_SERIAL_SQL} <= ?2`);
		/* Up to a normal serial, if given, as a picture needs. */
		const bounds = to === undefined ? [since] : [since, to];
		const [d, h, n, s, p, q] = await Promise.all([
			this.db.prepare(`SELECT ${SERIAL_DATE_SQL} AS day, "check", ` +
			    "verdict, " +
			    `count(*) AS n FROM compliance WHERE ${shown} AND ${after} ` +
			    `GROUP BY day, "check", verdict`).bind(...bounds).all(),
			this.db.prepare(`SELECT ${SERIAL_DATE_SQL} AS day, ` +
			    "count(DISTINCT " +
			    "serial) AS n FROM shown WHERE quarantined = 0 AND " +
			    `${after} GROUP BY day`).bind(...bounds).all(),
			this.db.prepare(`SELECT serial, "check", verdict, detail FROM ` +
			    "compliance WHERE serial = (SELECT max(serial) FROM " +
			    `compliance WHERE ${shown})`).all(),
			this.db.prepare(`SELECT "check", min(serial) AS first, ` +
			    "max(serial) AS last FROM compliance WHERE verdict = " +
			    `'inconsistent' AND ${shown} GROUP BY "check"`).all(),
			this.db.prepare("SELECT count(DISTINCT serial) AS checked, " +
			    "min(serial) AS first, max(serial) AS last FROM compliance " +
			    `WHERE ${shown}`).first(),
			this.db.prepare("SELECT count(DISTINCT serial) AS held FROM " +
			    "shown WHERE quarantined = 0").first(),
		]);
		const pr = p as { checked: number; first: number | null;
		    last: number | null } | null;
		return {
			days: d.results as ComplianceRows["days"],
			held: h.results as ComplianceRows["held"],
			newest: n.results as ComplianceRows["newest"],
			spans: s.results as ComplianceRows["spans"],
			progress: { checked: pr?.checked ?? 0, first: pr?.first ?? null,
			    last: pr?.last ?? null,
			    held: (q as { held: number } | null)?.held ?? 0 },
		};
	}

	/* One revision's compliance results, in no order. */
	async complianceOf(serial: number):
	    Promise<{ check: string; verdict: string; detail: string }[]> {
		const { results } = await this.db.prepare(`SELECT "check", ` +
		    "verdict, detail FROM compliance WHERE serial = ?1")
		    .bind(serial).all<{ check: string; verdict: string;
		    detail: string }>();
		return results;
	}

	/* A revision's events, as sentences, in order. */
	async eventTexts(serials: number[]): Promise<Map<number, string[]>> {
		const m = new Map<number, string[]>();
		for (const [serial, es] of await this.eventsOf(serials))
			m.set(serial, es.map((e) => e.text));
		return m;
	}

	/* The same, with each event's kind and TLD, which notes match. */
	async eventsOf(serials: number[]): Promise<Map<number, EventKey[]>> {
		const m = new Map<number, EventKey[]>();
		for (let i = 0; i < serials.length; i += BATCH) {
			const some = serials.slice(i, i + BATCH);
			const { results } = await this.db.prepare("SELECT serial, " +
			    "kind, tld, text FROM events WHERE source = 'root zone' " +
			    "AND serial IN (" + some.map((_, j) => `?${j + 1}`)
			    .join(",") + ") ORDER BY serial, ord").bind(...some)
			    .all<EventKey & { serial: number }>();
			for (const r of results) {
				const e = { kind: r.kind, tld: r.tld, text: r.text };
				const l = m.get(r.serial);
				if (l === undefined)
					m.set(r.serial, [e]);
				else
					l.push(e);
			}
		}
		return m;
	}

	async lines(serial: number): Promise<Line[]> {
		const { results } = await this.db.prepare("SELECT tld, text FROM " +
		    "tld_changes WHERE serial = ?1 ORDER BY ord").bind(serial)
		    .all<Line>();
		return results;
	}

	async tldLines(tld: string, limit: number):
	    Promise<{ serial: number; text: string; fetched_at: number }[]> {
		const { results } = await this.db.prepare("SELECT t.serial, " +
		    "t.text, c.fetched_at FROM tld_changes t JOIN changes c ON " +
		    "c.serial = t.serial WHERE t.tld = ?1 AND " +
		    fetched("t.serial") + " ORDER BY t.serial DESC " +
		    "LIMIT ?2").bind(tld, limit)
		    .all<{ serial: number; text: string; fetched_at: number }>();
		return results;
	}

	/* The serials either side of one, among revisions kept. */
	async neighbours(serial: number):
	    Promise<{ older: number | null; newer: number | null }> {
		const [o, n] = await Promise.all([
			this.db.prepare("SELECT max(serial) AS s FROM shown " +
			    "WHERE quarantined = 0 AND serial < ?1").bind(serial)
			    .first<{ s: number | null }>(),
			this.db.prepare("SELECT min(serial) AS s FROM shown " +
			    "WHERE quarantined = 0 AND serial > ?1").bind(serial)
			    .first<{ s: number | null }>(),
		]);
		return { older: o?.s ?? null, newer: n?.s ?? null };
	}

	async copies(serial: number): Promise<Row[]> {
		const { results } = await this.db.prepare("SELECT * FROM " +
		    "shown WHERE serial = ?1 ORDER BY fetched_at").bind(serial)
		    .all<Row>();
		return results;
	}

	/* The numbers behind the visualisations, in serial order. */
	async statRows(): Promise<(SizeRow & SignRow & KeyRow)[]> {
		const { results } = await this.db.prepare("SELECT serial, tlds, " +
		    "cc, generic, special, test, idn, signed, algorithms, digests, " +
		    "keys FROM stats WHERE serial IN (SELECT serial FROM shown) " +
		    "ORDER BY serial")
		    .all<SizeRow & SignRow & KeyRow>();
		return results;
	}

	/* The sources that may be shown, ours first. */
	async sources(): Promise<SourceRow[]> {
		const { results } = await this.db.prepare("SELECT name, title, " +
		    "url, credit, terms, derived FROM sources WHERE usable = 1 ORDER BY name != " +
		    "'rootchanges', name").all<SourceRow>();
		return results;
	}

	/* How many serials each shown source holds on each day. */
	async sourceHeld(): Promise<SourceHeld[]> {
		const { results } = await this.db.prepare("SELECT origin, " +
		    `${SERIAL_DATE_SQL} AS date, count(DISTINCT serial) AS n, ` +
		    "min(serial) AS " +
		    "first, max(serial) AS last FROM shown WHERE quarantined = 0 " +
		    "GROUP BY origin, date ORDER BY origin, date").all<SourceHeld>();
		return results;
	}

	/*
	 * How many revisions are held for each serial's date; how many
	 * sources hold each of them, the fewest of the day's; and the
	 * best and worst of their confidences, each serial counting at its
	 * best copy's.
	 */
	async held(): Promise<Held[]> {
		const { results } = await this.db.prepare(`SELECT ${SERIAL_DATE_SQL} ` +
		    "AS date, count(*) AS n, min(k) AS sources, max(c) AS best, " +
		    "min(c) AS low " +
		    "FROM (SELECT serial, count(DISTINCT origin) AS k, " +
		    "max(confidence) AS c FROM shown WHERE quarantined = 0 " +
		    "GROUP BY serial) GROUP BY date ORDER BY date").all<Held>();
		return results;
	}

	/*
	 * The sources other than our own fetches that have had copies
	 * filed at or after since, and what those copies span: the ones being
	 * back-filled now.
	 */
	async filling(since: number): Promise<Filling[]> {
		const { results } = await this.db.prepare("SELECT origin AS " +
		    "source, count(DISTINCT serial) AS zones, min(serial) AS first, " +
		    "max(serial) AS last FROM shown WHERE filed_at >= ?1 AND origin " +
		    "<> 'rootchanges' GROUP BY origin ORDER BY origin").bind(since)
		    .all<Filling>();
		return results;
	}
}
