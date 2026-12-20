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

/* Each revision's records in one form, and its content digest. */

import assert from "node:assert/strict";
import { test } from "node:test";
import { canonicalise, canonicalKey, canonicalText, type CanonicalStore,
    servedContent,
    type Uncanonical } from "../src/canonical.ts";
import { loadZone } from "../src/derive.ts";
import { sha256 } from "../src/poll.ts";
import { parseZone } from "../src/zone.ts";
import { axfr, baseZone, enc, NOW } from "./helpers.ts";

const text = (z: string) => canonicalText(parseZone(z));

test("The canonical form ignores order, case and repeats", () => {
	const z = baseZone(2026121900);
	const shuffled = z.split("\n").filter((l) => l !== "").reverse()
	    .map((l) => l.replace("ns1.example.", "NS1.Example."));
	const twice = [...shuffled, shuffled[2]].join("\n") + "\n";
	assert.equal(text(twice), text(z));
	/* Types in numeric order at each name: NS (2) before SOA (6). */
	assert.equal(text(z).split("\n")[0], ".\t518400\tIN\tNS\t" +
	    "a.root-servers.net.");
	assert.match(text(z).split("\n")[2], /^\.\t86400\tIN\tSOA\t/);
	assert.ok(text(z).endsWith("\n"));
	/* Canonical order compares names from the rightmost label. */
	assert.deepEqual(text(z).trimEnd().split("\n")
	    .map((l) => l.split("\t")[0]), [".", ".", ".", "example.",
	    "example.", "ns1.example.", "ns1.example.", "a.root-servers.net.",
	    "xn--p1ai."]);
});

test("A TTL or a record's data changes the canonical form", () => {
	const z = baseZone(2026121900);
	assert.notEqual(text(z.replace("ns1.example.\t172800",
	    "ns1.example.\t172801")), text(z));
	assert.notEqual(text(z.replace("192.0.2.1", "192.0.2.2")), text(z));
	/* The same record at two TTLs is two lines, the lower first. */
	const both = text(z + "ns1.example.\t1\tIN\tA\t192.0.2.1\n");
	assert.deepEqual(both.split("\n").filter((l) =>
	    l.startsWith("ns1.example.\t") && l.endsWith("\tA\t192.0.2.1")),
	    ["ns1.example.\t1\tIN\tA\t192.0.2.1",
	    "ns1.example.\t172800\tIN\tA\t192.0.2.1"]);
});

test("A zone file and an AXFR of the same zone agree", () => {
	const z = baseZone(2026121900);
	assert.equal(canonicalText(loadZone("axfr", axfr(z))), text(z));
	assert.equal(canonicalKey("ab".repeat(32)),
	    `canonical/ab/${"ab".repeat(32)}.zone.gz`);
});

class Store implements CanonicalStore {
	rows: (Uncanonical & { content: string | null;
	    bytes: Uint8Array | null })[] = [];
	kept = new Map<string, string>();
	problems: string[] = [];
	broken = false;

	async uncanonical(limit: number): Promise<Uncanonical[]> {
		if (this.broken)
			throw new Error("no D1");
		return this.rows.filter((r) => r.content === null).slice(0, limit);
	}
	async read(object: string): Promise<Uint8Array | null> {
		return this.rows.find((r) => r.object === object)?.bytes ?? null;
	}
	async putCanonical(content: string, t: Uint8Array): Promise<void> {
		this.kept.set(content, new TextDecoder().decode(t));
	}
	async setContent(serial: number, sha: string, content: string):
	    Promise<void> {
		this.rows.find((r) => r.serial === serial && r.sha256 === sha)!
		    .content = content;
	}
	async problem(_at: number, t: string): Promise<void> {
		this.problems.push(t);
	}
	add(serial: number, sha: string, kind: string,
	    bytes: Uint8Array | null): void {
		this.rows.push({ serial, sha256: sha, kind,
		    object: `${serial}-${sha}`, content: null, bytes });
	}
}

test("Copies with the same records get the same digest", async () => {
	const s = new Store();
	const z = baseZone(2026121900);
	s.add(2026121900, "a", "zone", enc(z));
	s.add(2026121900, "b", "axfr", axfr(z));
	s.add(2026121900, "c", "zone",
	    enc(z.replace("192.0.2.1", "192.0.2.9")));
	assert.equal(await canonicalise(s, NOW, { limit: 2 }), 2);
	assert.equal(await canonicalise(s, NOW, { limit: 2 }), 1);
	assert.equal(await canonicalise(s, NOW, { limit: 2 }), 0);
	const [a, b, c] = s.rows.map((r) => r.content);
	assert.equal(a, await sha256(enc(text(z))));
	assert.equal(b, a, "the AXFR holds the same records");
	assert.notEqual(c, a);
	assert.equal(s.kept.size, 2);
	assert.equal(s.kept.get(a!), text(z));
	assert.deepEqual(s.problems, []);
});

test("A copy that cannot be read is marked, and one missing tried again",
    async () => {
	const s = new Store();
	s.add(2026121900, "a", "zone", enc("this is not a zone\n"));
	s.add(2026121901, "b", "zone", null);
	s.add(2026121902, "c", "zone", enc(""));
	s.add(2026121903, "d", "zone", enc(baseZone(2026121900)));
	assert.equal(await canonicalise(s, NOW, { limit: 4 }), 4);
	assert.deepEqual(s.rows.map((r) => r.content), ["", null, "", ""],
	    "the missing one is tried again next run");
	assert.equal(s.problems.length, 4);
	assert.match(s.problems[0], /could not put 2026121900 \(a\) in canonical form/);
	assert.match(s.problems[1], /missing from the archive/);
	assert.match(s.problems[2], /no SOA/);
	assert.match(s.problems[3], /its SOA serial is 2026121900/);
	assert.equal(s.kept.size, 0);
	s.broken = true;
	await assert.rejects(canonicalise(s, NOW), /no D1/);
});

test("The records served are those held with most confidence, if a copy that may be offered holds them", () => {
	const a = "aa".repeat(32), b = "bb".repeat(32);
	const c = (content: string | null, confidence: number, offered: boolean,
	    quarantined = false) => ({ content, confidence, offered, quarantined });
	assert.equal(servedContent([]), null);
	assert.equal(servedContent([c(a, 5, true)]), a);
	/* Held only by a source that keeps its files in: not served. */
	assert.equal(servedContent([c(a, 5, false)]), null);
	/* Corroborated by one that allows it, at any confidence. */
	assert.equal(servedContent([c(a, 5, false), c(a, 4, true)]), a);
	/* The offered copy holds other records than the best: nothing. */
	assert.equal(servedContent([c(a, 5, false), c(b, 4, true)]), null);
	/* A copy held with less confidence that differs is outweighed. */
	assert.equal(servedContent([c(a, 5, true), c(b, 4, true)]), a);
	/* The best disagree: nothing. */
	assert.equal(servedContent([c(a, 4, true), c(b, 4, true)]), null);
	/* Quarantined, unreadable and not worked out copies do not count. */
	assert.equal(servedContent([c(b, 5, true, true), c(a, 1, true)]), a);
	assert.equal(servedContent([c("", 5, true), c(null, 5, true),
	    c(a, 1, true)]), a);
});
