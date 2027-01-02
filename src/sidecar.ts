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
 * The sidecar of a serial's records file (decision 0014):
 * /SERIAL.zone.gz.json, saying, for programs, what the file is, how it
 * was made, from which copies, and how far it is trusted and why.
 */

import { basisText, CONFIDENCE_RULE } from "./confidence.ts";
import { type SourceRow } from "./sources.ts";
import { SITE } from "./summary.ts";

/* Where the rule that grades confidence is written. */
export const RULE_URL = "https://github.com/strandkip/rootchanges/" +
    "blob/main/docs/decisions/0014-confidence-from-evidence.md";

/* What the sidecar needs of each copy of the serial. */
export interface SidecarCopy {
	origin: string;
	dataSource: string;
	source: string;
	kind: string;
	fetchedAt: number;
	sha256: string;
	size: number;
	checks: number;
	detail: string;
	zonemd: string | null;
	anchor: number | null;
	quarantined: boolean;
	content: string | null;
	confidence: number;
	agreeing: number;
	object: string | null;	/* its file, if offered as received */
}

export interface SidecarInput {
	serial: number;
	records: string;	/* the content digest of the records served */
	file: { sha256: string; size: number };
	copies: SidecarCopy[];
	sources: SourceRow[];
	compliance: { check: string; verdict: string; detail: string }[];
}

const iso = (ms: number) => new Date(ms).toISOString();

/* The sidecar, as JSON text. */
export function recordsSidecar(i: SidecarInput): string {
	const same = i.copies.filter((c) => !c.quarantined &&
	    c.content === i.records);
	/*
	 * The evidence for the records, whichever copy holds it: the best
	 * check among them, as the rule takes it, the ZONEMD digest from a
	 * copy whose ZONEMD checked, the trust anchor from one whose
	 * signatures did, and the most copies any of them counts.
	 */
	const best = same.length === 0 ? undefined : {
		confidence: Math.max(...same.map((c) => c.confidence)),
		checks: Math.max(...same.map((c) => c.checks)),
		agreeing: Math.max(...same.map((c) => c.agreeing)),
		zonemd: same.find((c) => c.checks === 2)?.zonemd ?? null,
		anchor: same.find((c) => c.checks >= 1)?.anchor ?? null,
	};
	const src = new Map(i.sources.map((s) => [s.name, s]));
	const url = `${SITE}/${i.serial}.zone.gz`;
	const out = {
		about: `What ${url} is, how it was made, and how far its ` +
		    "records are trusted, and why.",
		serial: i.serial,
		revision: `${SITE}/${i.serial}`,
		file: {
			url,
			sha256: i.file.sha256,
			size: i.file.size,
			form: "Gzipped. Comment lines, each beginning \"; \", " +
			    "say what it is; after them come the records, each " +
			    "once, in canonical form (RFC 4034 section 6.2) and " +
			    "canonical order (RFC 4034 sections 6.1 and 6.3), one " +
			    "per line in presentation format. The comments carry the " +
			    "confidence, so the file's SHA-256 changes when that " +
			    "does; the records' digest does not.",
		},
		records: {
			digest: i.records,
			digest_of: "The SHA-256 of the lines after the comments, " +
			    "uncompressed.",
			made: "Each copy listed was read as it was received, its " +
			    "records put in canonical form and order, and each " +
			    "repeat dropped; every one of them gives exactly these " +
			    "lines. Nothing else is changed: TTLs, and RDATA other " +
			    "than the names RFC 4034 section 6.2 lowercases, are as " +
			    "received.",
		},
		confidence: best === undefined ? null : {
			level: best.confidence,
			of: 5,
			basis: basisText(best.checks, best.agreeing, false),
			rule: CONFIDENCE_RULE,
			rule_text: RULE_URL,
			zonemd: best.checks === 2 ?
			    { checked: true, digest: best.zonemd } :
			    { checked: false },
			dnssec: best.checks >= 1 ?
			    { checked: true, anchor_key_tag: best.anchor,
			    signatures: best.checks === 2 ? "the DNSKEY and ZONEMD " +
			    "RRsets', the ZONEMD covering the rest" : "every one" } :
			    { checked: false },
			independent_copies: best.agreeing,
		},
		copies: same.map((c) => {
			const s = src.get(c.origin);
			return {
				collection: c.origin,
				collection_title: s?.title ?? null,
				collection_url: s === undefined || s.url === "" ? null : s.url,
				data_source: c.dataSource,
				received: iso(c.fetchedAt),
				as: c.kind === "axfr" ? "AXFR, the DNS messages as " +
				    "received" : "a master file",
				sha256: c.sha256,
				size: c.size,
				file: c.object === null ? null : `${SITE}/${c.object}`,
				checks: c.detail,
				confidence: c.confidence,
			};
		}),
		other_copies: i.copies.length - same.length,
		compliance: {
			about: `${SITE}/compliance`,
			results: i.compliance.map((c) => ({ check: c.check,
			    verdict: c.verdict, detail: c.detail })),
		},
	};
	return JSON.stringify(out, null, 2) + "\n";
}
