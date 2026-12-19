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

import { type History } from "./servers.ts";
import { type Revision, type Store } from "./poll.ts";

export const PROBLEMS_KEPT = 100;

export async function gzip(b: Uint8Array): Promise<Uint8Array> {
	const s = new Blob([b.slice()]).stream()
	    .pipeThrough(new CompressionStream("gzip"));
	return new Uint8Array(await new Response(s).arrayBuffer());
}

/*
 * Where a revision is kept: zones/YEAR/SERIAL.zone.gz or .axfr.gz, the
 * year from the serial's YYYYMMDDNN; a second, different copy of one
 * serial gets its hash in its name, as does anything quarantined.
 */
export function objectKey(rev: Revision, first: boolean,
    quarantined: boolean): string {
	const s = String(rev.serial);
	const year = /^(19|20)[0-9]{8}$/.test(s) ? s.slice(0, 4) : "other";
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
}

export class CloudStore implements Store {
	private db: D1Database;
	private bucket: R2Bucket;

	constructor(db: D1Database, bucket: R2Bucket) {
		this.db = db;
		this.bucket = bucket;
	}

	async latest(): Promise<number | null> {
		const r = await this.db.prepare("SELECT max(serial) AS s FROM " +
		    "revisions WHERE quarantined = 0").first<{ s: number | null }>();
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
		const key = objectKey(rev, seen.results.length === 0, quarantined);
		await this.bucket.put(key, await gzip(body), {
			httpMetadata: { contentType: "application/gzip" },
			customMetadata: {
				serial: String(rev.serial), sha256: rev.sha256,
				kind: rev.kind, source: rev.source,
				fetchedAt: String(rev.fetchedAt), size: String(rev.size),
				verified: String(rev.verified), detail: rev.detail,
				zonemd: rev.zonemd ?? "", anchor: String(rev.anchor ?? ""),
				provenance: rev.provenance,
			},
		});
		await this.db.prepare("INSERT INTO revisions (serial, sha256, " +
		    "kind, source, fetched_at, size, verified, detail, zonemd, " +
		    "anchor, provenance, object, quarantined) VALUES (?1, ?2, ?3, " +
		    "?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13)").bind(rev.serial,
		    rev.sha256, rev.kind, rev.source, rev.fetchedAt, rev.size,
		    rev.verified ? 1 : 0, rev.detail, rev.zonemd, rev.anchor,
		    rev.provenance, key, quarantined ? 1 : 0).run();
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
		const { results } = await this.db.prepare("SELECT * FROM revisions " +
		    "ORDER BY serial DESC, fetched_at DESC LIMIT ?1").bind(limit)
		    .all<Row>();
		return results;
	}

	async count(): Promise<number> {
		const r = await this.db.prepare("SELECT count(*) AS n FROM " +
		    "revisions WHERE quarantined = 0").first<{ n: number }>();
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
		return this.db.prepare("SELECT * FROM revisions WHERE object = ?1")
		    .bind(key).first<Row>();
	}
}
