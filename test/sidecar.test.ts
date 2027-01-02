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
import { CONFIDENCE_RULE } from "../src/confidence.ts";
import { recordsSidecar, RULE_URL, type SidecarCopy } from "../src/sidecar.ts";

const records = "ab".repeat(32);
const copy: SidecarCopy = { origin: "tldr",
    dataSource: "k.root-servers.net", source: "AXFR from k.root-servers.net",
    kind: "zone", fetchedAt: Date.UTC(2017, 0, 2, 3, 4, 5),
    sha256: "01".repeat(32), size: 1000, checks: 1,
    detail: "all 3 signatures verify", zonemd: null, anchor: 19036,
    quarantined: false, content: records, confidence: 4, agreeing: 2,
    object: null };

test("The sidecar says what the file is, how it was made and why it is " +
    "trusted", () => {
	const j = JSON.parse(recordsSidecar({ serial: 2017010200, records,
	    file: { sha256: "cd".repeat(32), size: 500 },
	    copies: [copy,
		{ ...copy, origin: "root-zone-history", dataSource: "IANA",
		    source: "a file", sha256: "02".repeat(32) },
		{ ...copy, sha256: "03".repeat(32), content: "ef".repeat(32),
		    confidence: 3, agreeing: 1 },
		{ ...copy, sha256: "04".repeat(32), quarantined: true }],
	    sources: [{ name: "tldr", title: "TLDR", url: "https://x.example/",
		credit: "", terms: "", derived: 0 },
		/* A private source: no address. */
		{ name: "root-zone-history", title: "Tuatara", url: "",
		credit: "", terms: "", derived: 0 }],
	    compliance: [{ check: "serial", verdict: "consistent",
		detail: "after 2017010101" }] }));
	assert.equal(j.serial, 2017010200);
	assert.equal(j.file.url,
	    "https://rootchanges.org/2017010200.zone.gz");
	assert.equal(j.file.sha256, "cd".repeat(32));
	assert.equal(j.records.digest, records);
	assert.deepEqual(j.confidence, { level: 4, of: 5,
	    basis: "DNSSEC, and 2 independent copies agree",
	    rule: CONFIDENCE_RULE, rule_text: RULE_URL,
	    zonemd: { checked: false },
	    dnssec: { checked: true, anchor_key_tag: 19036,
		signatures: "every one" },
	    independent_copies: 2 });
	/* Only the copies holding these records, and none quarantined. */
	assert.deepEqual(j.copies.map((c: any) => [c.collection,
	    c.data_source, c.sha256]), [
		["tldr", "k.root-servers.net", "01".repeat(32)],
		["root-zone-history", "IANA", "02".repeat(32)],
	]);
	assert.equal(j.copies[0].received, "2017-01-02T03:04:05.000Z");
	assert.equal(j.copies[0].collection_title, "TLDR");
	assert.equal(j.copies[0].collection_url, "https://x.example/");
	assert.equal(j.copies[1].collection_title, "Tuatara");
	assert.equal(j.copies[1].collection_url, null);
	assert.equal(j.copies[0].file, null);
	assert.equal(j.other_copies, 2);
	assert.deepEqual(j.compliance.results, [{ check: "serial",
	    verdict: "consistent", detail: "after 2017010101" }]);
});

test("The sidecar of ZONEMD-checked records gives the digest", () => {
	const j = JSON.parse(recordsSidecar({ serial: 2026122100, records,
	    file: { sha256: "cd".repeat(32), size: 500 },
	    copies: [{ ...copy, origin: "rootchanges", checks: 2,
		confidence: 5, agreeing: 1, zonemd: "77".repeat(48),
		anchor: 38696, object: "zones/2026/2026122100.axfr.gz" }],
	    sources: [], compliance: [] }));
	assert.equal(j.confidence.level, 5);
	assert.equal(j.confidence.basis, "ZONEMD and DNSSEC");
	assert.deepEqual(j.confidence.zonemd, { checked: true,
	    digest: "77".repeat(48) });
	assert.equal(j.copies[0].file,
	    "https://rootchanges.org/zones/2026/2026122100.axfr.gz");
});

test("The sidecar takes the evidence from whichever copy holds it", () => {
	const j = JSON.parse(recordsSidecar({ serial: 2026122100, records,
	    file: { sha256: "cd".repeat(32), size: 500 },
	    copies: [
		{ ...copy, checks: 0, confidence: 5, agreeing: 2, anchor: null },
		{ ...copy, origin: "rootchanges", checks: 2, confidence: 5,
		    agreeing: 2, zonemd: "77".repeat(48), anchor: 38696 },
		{ ...copy, checks: 1, confidence: 5, agreeing: 2, anchor: 1 }],
	    sources: [], compliance: [] }));
	assert.equal(j.confidence.basis, "ZONEMD and DNSSEC");
	assert.deepEqual(j.confidence.zonemd, { checked: true,
	    digest: "77".repeat(48) });
	assert.equal(j.confidence.dnssec.anchor_key_tag, 38696);
	/* With no copy holding the records, no confidence is claimed. */
	const none = JSON.parse(recordsSidecar({ serial: 2026122100, records,
	    file: { sha256: "cd".repeat(32), size: 500 },
	    copies: [{ ...copy, quarantined: true }], sources: [],
	    compliance: [] }));
	assert.equal(none.confidence, null);
	assert.deepEqual(none.copies, []);
	assert.equal(none.other_copies, 1);
});
