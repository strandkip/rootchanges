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

/* Working out what changed, from the archive, and saying it. */

import assert from "node:assert/strict";
import { test } from "node:test";
import { complianceEvents, LOOKUP_WINDOW } from "../src/compliance.ts";
import { type TldDb } from "../src/ianadb.ts";
import { daysApart, derive, type Derived, type DeriveStore, keep, type Kept,
    loadZone, MAX_GAP_DAYS }
    from "../src/derive.ts";
import { headline, lineText, summaryText, thousands, title }
    from "../src/summary.ts";
import { type Event } from "../src/events.ts";
import { WireError } from "../src/wire.ts";
import { parseZone } from "../src/zone.ts";
import { axfr, baseZone, enc, NOW } from "./helpers.ts";

class Archive implements DeriveStore {
	kept: (Kept & { verified: boolean; bytes: Uint8Array | null })[] = [];
	derived = new Map<number, Derived>();
	problems: string[] = [];
	db: TldDb | null = null;
	/* Lookups by name: when, and what the DNS gave. */
	lookups = new Map<string, [number, string[]][]>();

	async pending(limit: number): Promise<Kept[]> {
		return this.kept.filter((k) => k.verified &&
		    !this.derived.has(k.serial)).sort((a, b) => b.serial - a.serial)
		    .slice(0, limit);
	}
	async before(serial: number): Promise<Kept | null> {
		const older = this.kept.filter((k) => k.verified &&
		    k.serial < serial).sort((a, b) => b.serial - a.serial);
		return older[0] ?? null;
	}
	async read(object: string): Promise<Uint8Array | null> {
		return this.kept.find((k) => k.object === object)?.bytes ?? null;
	}
	tries = new Map<string, number>();
	/* A save this refuses throws, as D1 does when a row is too big. */
	refuse: (d: Derived) => boolean = () => false;

	async begin(item: string): Promise<number> {
		const n = (this.tries.get(item) ?? 0) + 1;
		this.tries.set(item, n);
		return n;
	}
	async finish(item: string): Promise<void> {
		this.tries.delete(item);
	}
	async saveDerived(d: Derived): Promise<void> {
		if (this.refuse(d))
			throw new Error("string or blob too big");
		this.derived.set(d.changes.serial, d);
	}
	async problem(_at: number, text: string): Promise<void> {
		this.problems.push(text);
	}
	async ianaDb(): Promise<TldDb | null> {
		return this.db;
	}
	async lookupsFor(_serial: number, at: number):
	    Promise<Map<string, string[]>> {
		const m = new Map<string, string[]>();
		for (const [n, l] of this.lookups) {
			const first = l.filter(([t]) => t >= at && t < at +
			    LOOKUP_WINDOW).sort(([a], [b]) => a - b)[0];
			if (first !== undefined)
				m.set(n, first[1]);
		}
		return m;
	}
	add(serial: number, kind: string, bytes: Uint8Array | null,
	    verified = true): void {
		this.kept.push({ serial, kind, object: `${serial}.${kind}`,
		    fetchedAt: NOW, origin: "rootchanges", checks: 2, verified,
		    bytes });
	}
}

test("AXFRs as kept read back as the zone", () => {
	const text = baseZone(2026121900);
	const rrs = loadZone("axfr", axfr(text));
	assert.equal(rrs.length, parseZone(text).length);
	assert.throws(() => loadZone("axfr", axfr(text).slice(0, -3)),
	    WireError);
	assert.throws(() => loadZone("axfr", new Uint8Array(0)), WireError);
	assert.throws(() => loadZone("tape", new Uint8Array(0)), /unknown/);
});

test("The first revision is a baseline, the next says what changed", async () => {
	const a = new Archive();
	a.add(2026121900, "zone", enc(baseZone(2026121900)));
	a.add(2026121901, "axfr", axfr(baseZone(2026121901,
	    "new.\t172800\tIN\tNS\tns1.example.")));
	a.add(2026121902, "zone", enc(baseZone(2026121902)), false);
	/* Out of time: nothing is begun. */
	assert.equal(await derive(a, NOW, { until: Date.now() - 1 }), 0);
	assert.equal(a.derived.size, 0);
	/* Newest first, each against the one before it. */
	assert.equal(await derive(a, NOW, { limit: 1 }), 1);
	assert.deepEqual([...a.derived.keys()], [2026121901]);
	assert.equal(await derive(a, NOW), 1);
	const first = a.derived.get(2026121900)!;
	assert.equal(first.changes.previous, null);
	assert.deepEqual(first.changes.lines, []);
	assert.equal(first.added, 0);
	assert.equal(first.full, null);
	assert.match(first.summary, /: the first in the archive, with 2 TLDs\. https:\/\/rootchanges\.org\/2026121900\n$/);
	const second = a.derived.get(2026121901)!;
	assert.equal(second.changes.previous, 2026121900);
	assert.deepEqual(second.changes.lines, [{ tld: "new",
	    text: "TLD added: NS ns1.example; unsigned." }]);
	assert.match(second.full!, /^\+new\.\t172800\tIN\tNS\tns1\.example\.$/m);
	assert.equal(second.added, 2);
	assert.equal(second.removed, 1);
	assert.equal(first.stats!.tlds, 2);
	assert.equal(second.stats!.tlds, 3);
	assert.equal(second.stats!.serial, 2026121901);
	/* Nothing left: the unchecked revision is never worked out. */
	assert.equal(await derive(a, NOW), 0);
	assert.deepEqual(a.problems, []);
});

test("Revisions more than a week apart are not compared", async () => {
	const a = new Archive();
	a.add(2026120400, "zone", enc(baseZone(2026120400)));
	a.add(2026121200, "zone", enc(baseZone(2026121200,
	    "new.\t172800\tIN\tNS\tns1.example.")));
	a.add(2026121900, "zone", enc(baseZone(2026121900)));
	assert.equal(await derive(a, NOW), 3);
	const far = a.derived.get(2026121200)!;
	assert.equal(far.changes.previous, null, "eight days back");
	assert.equal(far.changes.nearest, 2026120400);
	assert.deepEqual(far.changes.lines, []);
	assert.deepEqual(far.changes.events, []);
	assert.equal(far.full, null);
	assert.equal(far.added, 0);
	assert.equal(far.stats!.tlds, 3, "its numbers are still worked out");
	assert.ok(far.compliance.some((r) => r.check === "serial" &&
	    r.verdict === "consistent"), "its serial is still checked");
	assert.match(far.summary, /: the revision before it in the archive, 2026120400, is more than a week earlier, too far back to compare, so no changes are worked out until the revisions between are filed, with 3 TLDs\. /);
	const near = a.derived.get(2026121900)!;
	assert.equal(near.changes.previous, 2026121200, "a week to the day");
	assert.equal(near.changes.nearest ?? null, null);
	assert.deepEqual(near.changes.lines.map((l) => l.tld), ["new"]);
	const first = a.derived.get(2026120400)!;
	assert.equal(first.changes.nearest ?? null, null, "the first is first");
	assert.equal(MAX_GAP_DAYS, 7);
	/* A serial that is not a date goes by when the copy was fetched. */
	const k = (serial: number, fetchedAt: number) => ({ serial, kind: "zone",
	    object: "o", fetchedAt, origin: "x", checks: 0 });
	assert.equal(daysApart(k(1, 0), k(2, 8 * 86400000 + 5)), 8);
	/* And through derive: serials that are not dates, by fetch time. */
	const b = new Archive();
	b.add(1, "zone", enc(baseZone(1)));
	b.add(2, "zone", enc(baseZone(2)));
	b.add(3, "zone", enc(baseZone(3)));
	b.kept[1].fetchedAt = b.kept[0].fetchedAt + 8 * 86400000;
	b.kept[2].fetchedAt = b.kept[1].fetchedAt + 7 * 86400000;
	assert.equal(await derive(b, NOW), 3);
	assert.equal(b.derived.get(2)!.changes.nearest, 1, "eight days");
	assert.equal(b.derived.get(3)!.changes.previous, 2, "seven days");
	assert.equal(daysApart(k(2026121200, 0), k(2026121900, 0)), 7);
});

test("A check that starts or stops failing is an event", async () => {
	const a = new Archive();
	const sha1 = "example.\t86400\tIN\tDS\t1 13 1 " + "00".repeat(20);
	a.add(2026121900, "zone", enc(baseZone(2026121900)));
	a.add(2026121901, "zone", enc(baseZone(2026121901, sha1)));
	a.add(2026121902, "zone", enc(baseZone(2026121902, sha1)));
	a.add(2026121903, "zone", enc(baseZone(2026121903)));
	assert.equal(await derive(a, NOW), 4);
	const said = (serial: number) => a.derived.get(serial)!.changes.events
	    .filter((e) => e.kind === "compliance").map((e) => e.text);
	assert.deepEqual(said(2026121901), ["The DS digests check found " +
	    "something inconsistent in a TLD manager's data: SHA-1 (MUST NOT, RFC 9904 and RFC 9905, " +
	    "in the IANA registries): 1 TLD, .example."]);
	assert.deepEqual(said(2026121902), [], "still failing is no news");
	assert.deepEqual(said(2026121903),
	    ["The DS digests check is consistent again."]);
	assert.deepEqual(said(2026121900), [], "the first revision has none");
});

test("IANA's database and the DNS lookups reach the checks", async () => {
	const a = new Archive();
	a.add(2026121900, "zone", enc(baseZone(2026121900)));
	a.db = { generated: Date.UTC(2027, 0, 1), tlds: [{ name: "example",
	    status: "reserved", type: "special-use" }] };
	/* And the lookups after the revision, the first of them. */
	const at = a.kept[0].fetchedAt;
	a.lookups.set("ns1.example", [[at + 2000, ["192.0.2.1", "2001:db8::1"]],
	    [at + 1000, ["192.0.2.9"]], [at - 1000, ["192.0.2.1"]]]);
	await derive(a, NOW);
	const r = a.derived.get(2026121900)!.compliance;
	assert.deepEqual(r.filter((x) => x.check === "iana-db" ||
	    x.check === "reserved-names").map((x) => x.verdict),
	    ["inconsistent", "inconsistent"]);
	assert.match(r.find((x) => x.check === "glue-dns")!.detail,
	    /^glue the DNS does not give: ns1\.example\. 192\.0\.2\.1, /);
});

test("A revision that cannot be read is noted, and saved only if it never will be", async () => {
	const a = new Archive();
	a.add(1, "zone", enc("this is not a zone\n"));
	a.add(2, "zone", null);
	assert.equal(await derive(a, NOW), 2);
	assert.match(a.derived.get(1)!.error!, /line 1/);
	assert.equal(a.derived.has(2), false);
	assert.equal(a.problems.length, 2);
	assert.match(a.problems[0], /could not work out what changed in 2: 2\.zone is missing/);
});

test("A revision that cannot be saved holds up no other, and is given up",
    async () => {
	const a = new Archive();
	a.add(2026121900, "zone", enc(baseZone(2026121900)));
	a.add(2026121901, "zone", enc(baseZone(2026121901)));
	a.refuse = (d) => d.changes.serial === 2026121901 && d.error === null;
	await derive(a, NOW);
	assert.deepEqual([...a.derived.keys()], [2026121900],
	    "the older one is worked out all the same");
	assert.match(a.problems[0], /^could not save what changed in 2026121901: /);
	await derive(a, NOW);
	await derive(a, NOW);
	assert.equal(a.derived.has(2026121901), false);
	await derive(a, NOW);
	assert.equal(a.derived.get(2026121901)!.error,
	    "3 runs began it and did not finish");
	assert.equal(a.tries.size, 0);
});

test("A revision that ends the run each time is given up", async () => {
	const a = new Archive();
	a.add(2026121900, "zone", enc(baseZone(2026121900)));
	/* Begun by three runs that never came back. */
	a.tries.set("changes in 2026121900", 3);
	await derive(a, NOW);
	assert.match(a.derived.get(2026121900)!.error!, /did not finish/);
	assert.equal(a.problems.length, 1);
	/* The archive not answering is no reason to give up. */
	const b = new Archive();
	b.add(2, "zone", null);
	for (let i = 0; i < 5; i++)
		await derive(b, NOW);
	assert.equal(b.derived.size, 0);
	assert.equal(b.tries.size, 0);
});

test("The changes kept for one revision are limited", async () => {
	const a = new Archive();
	const many = Array.from({ length: 6000 }, (_, i) =>
	    `t${i}.\t172800\tIN\tNS\tns1.example.`).join("\n");
	a.add(2026121900, "zone", enc(baseZone(2026121900)));
	a.add(2026121901, "zone", enc(baseZone(2026121901, many)));
	await derive(a, NOW);
	const c = a.derived.get(2026121901)!;
	assert.equal(c.changes.lines.length, 5001);
	assert.deepEqual(c.changes.lines.at(-1), { tld: ".",
	    text: "1000 more changes, too many to list." });
	assert.equal(c.changes.events.length, 5000);
	assert.match(c.summary, /1000 more changes, too many to list/);
	assert.equal(c.added, 6001, "the counts are of them all");
	/* Few but long ones are limited too. */
	const long = Array.from({ length: 10 }, () => ({ text:
	    "x".repeat(90_000) }));
	assert.equal(keep(long).length, 4);
	assert.equal(keep(long.slice(0, 4)).length, 4);
});

const changes = {
	serial: 2026121901, previous: 2026121900, fetchedAt: Date.UTC(2026, 11,
	    19, 12, 3), origin: "rootchanges", checks: 2, tlds: 1442,
	lines: [{ tld: ".", text: "SOA refresh 1800 to 3600." },
	    { tld: "example", text: "DS added: 12345 13 2 (ECDSAP256SHA256, " +
	    "SHA-256), now signed." }],
	rrsig: { added: 3, removed: 3 }, nsec: { added: 0, removed: 0 },
	events: [] as Event[],
};

test("Summaries: a heading, a line for each change, and the counts", () => {
	assert.equal(summaryText(changes),
	    "Root zone 2026121901 (fetched 2026-12-19 12:03 UTC, ZONEMD and " +
	    "DNSSEC checked), changes since 2026121900:\n\n" +
	    "  the root zone: SOA refresh 1800 to 3600.\n" +
	    "  example: DS added: 12345 13 2 (ECDSAP256SHA256, SHA-256), now " +
	    "signed.\n\n" +
	    "1 delegation changed; 1,442 TLDs. " +
	    "https://rootchanges.org/2026121901\n");
	assert.equal(summaryText({ ...changes, lines: [] }),
	    "Root zone 2026121901 (fetched 2026-12-19 12:03 UTC, ZONEMD and " +
	    "DNSSEC checked): the serial and signatures only since 2026121900. " +
	    "https://rootchanges.org/2026121901\n");
	assert.equal(summaryText({ ...changes, lines: [], origin:
	    "root-zone-history", checks: 0, rrsig: { added: 0, removed: 0 } }),
	    "Root zone 2026121901 (from root-zone-history, dated 2026-12-19 " +
	    "12:03 UTC, not checked): the serial only since 2026121900. " +
	    "https://rootchanges.org/2026121901\n",
	    "an archive's copy, from before the root was signed");
	/* An event with no records changed, from a check, is told. */
	assert.equal(summaryText({ ...changes, lines: [], events: [{ tld: ".",
	    kind: "compliance", text: "The glue and the DNS check found " +
	    "something inconsistent.", short: "the glue and the DNS check " +
	    "failing" }] }),
	    "Root zone 2026121901 (fetched 2026-12-19 12:03 UTC, ZONEMD and " +
	    "DNSSEC checked), changes since 2026121900:\n\n" +
	    "The glue and the DNS check found something inconsistent.\n\n" +
	    "In its records, the serial and signatures only. " +
	    "https://rootchanges.org/2026121901\n");
	/* And its title, from the event's own phrase. */
	assert.equal(title(headline({ ...changes, lines: [],
	    events: complianceEvents([{ check: "glue-dns",
	    verdict: "consistent", detail: "" }], [{ check: "glue-dns",
	    verdict: "inconsistent", detail: "glue the DNS does not give" }]) })),
	    "Root zone 2026121901: the glue and the DNS check failing");
	assert.match(summaryText({ ...changes, origin: "root-zone-history",
	    checks: 1 }), /^Root zone 2026121901 \(from root-zone-history, dated 2026-12-19 12:03 UTC, every signature checked\), changes/);
	assert.match(summaryText({ ...changes, checks: 7 }), /UTC, checks 7\)/,
	    "a grade it does not know is shown, not taken for none");
	assert.match(summaryText({ ...changes, lines: [changes.lines[0]] }),
	    /SOA refresh 1800 to 3600\.\n\nThe root zone's own records changed; 1,442 TLDs\. /);
	const said = summaryText({ ...changes, events: [{ tld: "example",
	    kind: "signed", text: ".example is now signed, with ECDSAP256SHA256.",
	    short: ".example signed" }] });
	assert.match(said, /changes since 2026121900:\n\n\.example is now signed, with ECDSAP256SHA256\.\n\nIn detail:\n\n  the root zone: SOA/,
	    "what happened first, then the detail");
	assert.equal(lineText(changes.lines[1], 2026121901),
	    "example: DS added: 12345 13 2 (ECDSAP256SHA256, SHA-256), now " +
	    "signed (root zone 2026121901).");
});

test("Titles", () => {
	const h = { serial: 5, previous: 4, changed: 0, own: false,
	    signed: true, said: null as string | null };
	assert.equal(title(h), "Root zone 5: the serial and signatures only");
	assert.equal(title({ ...h, signed: false }),
	    "Root zone 5: the serial only", "before the root was signed");
	assert.equal(title({ ...h, said: "" }),
	    "Root zone 5: the serial and signatures only", "no events");
	assert.equal(title({ ...h, said: "the glue and the DNS check failing" }),
	    "Root zone 5: the glue and the DNS check failing",
	    "an event from its checks, with no records changed");
	assert.equal(title({ ...h, previous: null }),
	    "Root zone 5: the first in the archive");
	assert.equal(title({ ...h, previous: null, nearest: 3 }),
	    "Root zone 5: too far from 3 to compare");
	assert.equal(title({ ...h, changed: 1 }),
	    "Root zone 5: 1 delegation changed");
	assert.equal(title({ ...h, changed: 1500, own: true }),
	    "Root zone 5: 1,500 delegations changed, the root zone's own " +
	    "records changed", "not classified yet");
	assert.equal(title({ ...h, own: true, said: "a new ZSK" }),
	    "Root zone 5: a new ZSK", "the events' headline");
	assert.equal(title({ ...h, changed: 2, said: "" }),
	    "Root zone 5: 2 delegations changed", "no events, TTLs say");
	assert.deepEqual([0, 999, 1000, 1234567].map(thousands),
	    ["0", "999", "1,000", "1,234,567"]);
});

test("Working out stops when time runs out, partway", async () => {
	const a = new Archive();
	for (let i = 0; i < 3; i++)
		a.add(2026121900 + i, "zone", enc(baseZone(2026121900 + i)));
	const until = Date.now() + 60_000;
	const save = a.saveDerived.bind(a);
	const now = Date.now;
	a.saveDerived = async (d: Parameters<typeof save>[0]) => {
		Date.now = () => until;
		return save(d);
	};
	try {
		assert.equal(await derive(a, NOW, { until }), 1);
	} finally {
		Date.now = now;
	}
	assert.deepEqual([...a.derived.keys()], [2026121902]);
	assert.equal(await derive(a, NOW), 2);
});
