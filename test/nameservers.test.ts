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
import { type Answer, addressText, BODY_MAX, dohAnswer, jsonMax,
    LookupError, radarMappings, RECORDS_MAX, cymruMappings, cymruName, cymruStep,
    dnsStep, glueStep, type Lookup, nameServers, parseAddress, radarStep,
    revisionLookups } from "../src/nameservers.ts";
import { CloudStore } from "../src/store.ts";
import { quiet, share } from "../src/work.ts";
import { baseZone, database, MemoryBucket } from "./helpers.ts";

const NOW = Date.UTC(2026, 11, 20, 12);
const DAY = 86_400_000;
const enc = (s: string) => new TextEncoder().encode(s);

test("Addresses are kept in one form", () => {
	for (const [text, kept] of [["192.0.2.1", "192.0.2.1"],
	    ["2001:DB8:0:0:0:0:0:1", "2001:db8::1"], ["2001:db8::1", "2001:db8::1"],
	    ["::1", "::1"], ["2001:db8:1:0:0:1:0:1", "2001:db8:1::1:0:1"],
	    ["1:2:3:4:5:6:7:8", "1:2:3:4:5:6:7:8"],
	    ["::ffff:192.0.2.1", "::ffff:c000:201"],
	    ["1:2:3:4:5:6:1.2.3.4", "1:2:3:4:5:6:102:304"],
	    ["64:ff9b::198.41.0.4", "64:ff9b::c629:4"]])
		assert.equal(addressText(parseAddress(text)!), kept, text);
	for (const bad of ["256.0.0.1", "1.2.3", "1::2::3", "1:2:3:4:5:6:7:8:9",
	    "12345::", "example.", "", "1:2:3:4:5:6:7", "::256.0.0.1",
	    "1:2:3:4:5:6:7:1.2.3.4", "1.2.3.4::", ":::1.2.3.4", "::1.2.3"])
		assert.equal(parseAddress(bad), null, bad);
});

test("Team Cymru is asked under its own names, and read as it answers", () => {
	assert.equal(cymruName(parseAddress("192.0.2.1")!),
	    "1.2.0.192.origin.asn.cymru.com");
	assert.equal(cymruName(parseAddress("2001:db8::1")!),
	    "1." + "0.".repeat(23) + "8.b.d.0.1.0.0.2.origin6.asn.cymru.com");
	assert.deepEqual(cymruMappings('"13335 | 1.1.1.0/24 | AU | apnic | 2011-08-11"'),
	    [{ prefix: "1.1.1.0/24", asn: 13335 }]);
	/* A prefix with two origins is two mappings. */
	assert.deepEqual(cymruMappings("64500 64501 | 2001:db8::/32 | ZZ | ripencc |"),
	    [{ prefix: "2001:db8::/32", asn: 64500 },
	    { prefix: "2001:db8::/32", asn: 64501 }]);
	for (const bad of ["", "NA | NA", "x | 1.1.1.0/24", "1 | nonsense"])
		assert.deepEqual(cymruMappings(bad), [], bad);
});

test("A revision's name servers and their glue are found", () => {
	const ns = nameServers("zone", enc(baseZone(2026122000)));
	assert.deepEqual(ns.names, ["a.root-servers.net", "b.root-servers.net",
	    "ns1.example"]);
	assert.deepEqual(ns.glue.sort(), [["a.root-servers.net", "198.41.0.4"],
	    ["ns1.example", "192.0.2.1"], ["ns1.example", "2001:db8::1"]]);
});

/* A resolver and Radar that answer from tables. */
function fakeNet(dns: Map<string, Answer>, radar: boolean): Lookup & { asked: string[] } {
	const asked: string[] = [];
	return {
		asked,
		resolver: "resolver.example",
		async query(name, type) {
			asked.push(`${name} ${type}`);
			const a = dns.get(`${name} ${type}`);
			if (a === undefined)
				throw new Error("no answer");
			return a;
		},
		radar: radar ? async (address) => address === "192.0.2.1" ?
		    [{ prefix: "192.0.2.0/24", asn: 64496 }] : [] : null,
	};
}

test("Glue and the DNS both give addresses, and each is looked up once a day", async (t) => {
	let d;
	try {
		d = await database();
	} catch {
		t.skip("node:sqlite needs Node.js 22.13 or later");
		return;
	}
	const bucket = new MemoryBucket();
	const store = new CloudStore(d.d1, bucket as any);
	d.db.prepare("INSERT INTO revisions (serial, sha256, kind, source, " +
	    "fetched_at, size, verified, detail, zonemd, anchor, provenance, " +
	    "object, quarantined) VALUES (2026122000, 'a', 'zone', 's', 0, 1, 1, " +
	    "'', NULL, NULL, 'p', 'zones/2026/2026122000.zone.gz', 0)").run();
	const { gzip } = await import("../src/store.ts");
	await bucket.put("zones/2026/2026122000.zone.gz",
	    await gzip(enc(baseZone(2026122000))));
	const dns = new Map<string, Answer>([
		/* The DNS says something other than the glue. */
		["ns1.example 1", { status: 0, ad: true,
		    records: [{ type: 1, data: "192.0.2.99" }, { type: 5, data: "x." }] }],
		["ns1.example 28", { status: 0, ad: true, records: [] }],
		["a.root-servers.net 1", { status: 0, ad: false,
		    records: [{ type: 1, data: "198.41.0.4" }] }],
		/* SERVFAIL is no answer; NXDOMAIN would be. */
		["a.root-servers.net 28", { status: 2, ad: false, records: [] }],
		["b.root-servers.net 1", { status: 3, ad: false, records: [] }],
		["b.root-servers.net 28", { status: 3, ad: false, records: [] }],
		["1.2.0.192.origin.asn.cymru.com 16", { status: 0, ad: false,
		    records: [{ type: 16, data: '"64496 | 192.0.2.0/24 | ZZ | arin | "' }] }],
	]);
	const net = fakeNet(dns, true);
	const run = (at: number) => share([glueStep(store, at),
	    dnsStep(store, net, at), cymruStep(store, net, at),
	    radarStep(store, net, at)]);
	const done = await run(NOW);
	assert.equal(done[0], 1, "the newest revision's glue, once");
	assert.equal(done[1], 3, "every name in the DNS");
	const rows = (sql: string) => d.db.prepare(sql).all().map((x: any) => ({ ...x }));
	assert.deepEqual(rows("SELECT name, address, provenance, detail FROM " +
	    "ns_addresses ORDER BY name, address, provenance"), [
		{ name: "a.root-servers.net", address: "198.41.0.4",
		    provenance: "dns", detail: "from resolver.example: A not " +
		    "validated, AAAA rcode 2" },
		{ name: "a.root-servers.net", address: "198.41.0.4",
		    provenance: "root zone glue", detail: "revision 2026122000" },
		{ name: "ns1.example", address: "192.0.2.1",
		    provenance: "root zone glue", detail: "revision 2026122000" },
		{ name: "ns1.example", address: "192.0.2.99", provenance: "dns",
		    detail: "from resolver.example: A validated, AAAA validated" },
		{ name: "ns1.example", address: "2001:db8::1",
		    provenance: "root zone glue", detail: "revision 2026122000" },
	]);
	/* Each lookup kept as it was answered; a failed query is no answer. */
	assert.deepEqual(rows("SELECT name, at, answered, addresses FROM " +
	    "dns_lookups ORDER BY name"), [
		{ name: "a.root-servers.net", at: NOW, answered: 0,
		    addresses: '["198.41.0.4"]' },
		{ name: "b.root-servers.net", at: NOW, answered: 1,
		    addresses: "[]" },
		{ name: "ns1.example", at: NOW, answered: 1,
		    addresses: '["192.0.2.99"]' },
	]);
	/*
	 * Every address, from either, asked of both sources once: those
	 * known when their batch was fetched in this run, the rest in the
	 * next.
	 */
	const next = await run(NOW + 60_000);
	assert.deepEqual([next[0], next[1]], [0, 0]);
	assert.equal(done[2] + next[2], 4);
	assert.equal(done[3] + next[3], 4);
	assert.deepEqual(rows("SELECT address, source, prefix, asn FROM " +
	    "origin_asns ORDER BY address, source"), [
		{ address: "192.0.2.1", source: "Cloudflare Radar",
		    prefix: "192.0.2.0/24", asn: 64496 },
		{ address: "192.0.2.1", source: "Team Cymru",
		    prefix: "192.0.2.0/24", asn: 64496 },
	]);
	/* Nothing again within the day; all of it again after. */
	assert.deepEqual(await run(NOW + DAY / 2), [0, 0, 0, 0]);
	assert.deepEqual(await run(NOW + DAY + 120_000), [0, 3, 4, 4]);
	/* Without a token, Radar is not asked. */
	assert.deepEqual(await share([radarStep(store, fakeNet(dns, false),
	    NOW + 3 * DAY)]), [0]);
});

test("A revision we fetch has its name servers looked up for it",
    async (t) => {
	let d;
	try {
		d = await database();
	} catch {
		t.skip("node:sqlite needs Node.js 22.13 or later");
		return;
	}
	const bucket = new MemoryBucket();
	let now = NOW;
	const store = new CloudStore(d.d1, bucket as any, () => now);
	const { gzip } = await import("../src/store.ts");
	const file = async (serial: number, origin: string) => {
		d.db.prepare("INSERT INTO revisions (serial, sha256, kind, " +
		    "source, fetched_at, size, verified, detail, zonemd, anchor, " +
		    "provenance, object, quarantined, origin) VALUES (?1, ?2, " +
		    "'zone', 's', ?3, 1, 1, '', NULL, NULL, 'p', ?4, 0, ?5)")
		    .run(serial, String(serial), NOW, `z/${serial}`, origin);
		await bucket.put(`z/${serial}`, await gzip(enc(baseZone(serial))));
	};
	/* From an archive: recorded, but nothing to look up for it. */
	await file(2026121900, "root-zone-history");
	await share([glueStep(store, NOW)]);
	const count = (sql: string) =>
	    (d.db.prepare(sql).get() as { n: number }).n;
	assert.equal(count("SELECT count(*) AS n FROM ns_recorded"), 1);
	assert.equal(count("SELECT count(*) AS n FROM ns_due"), 0);
	/* Our own fetch: every name is due, for it. */
	await file(2026122000, "rootchanges");
	await share([glueStep(store, NOW)]);
	assert.equal(count("SELECT count(*) AS n FROM ns_due WHERE serial = " +
	    "2026122000"), 3);
	const dns = new Map<string, Answer>([
		["ns1.example 1", { status: 0, ad: true,
		    records: [{ type: 1, data: "192.0.2.1" }] }],
		["ns1.example 28", { status: 0, ad: true, records: [] }],
		["a.root-servers.net 1", { status: 0, ad: false, records: [] }],
		["a.root-servers.net 28", { status: 0, ad: false, records: [] }],
		["b.root-servers.net 1", { status: 0, ad: false, records: [] }],
		["b.root-servers.net 28", { status: 2, ad: false, records: [] }],
	]);
	const net = fakeNet(dns, false);
	/* A daily lookup in the window, which the revision's own replace. */
	await store.recordDns("ns1.example", NOW + 1000, ["192.0.2.7"], "",
	    true);
	assert.deepEqual([...await store.lookupsFor(2026122000, NOW)],
	    [["ns1.example", ["192.0.2.7"]]], "the window, until its own");
	assert.equal(await revisionLookups(store, net, 0), 0, "out of time");
	assert.equal(await revisionLookups(store, net, Infinity,
	    { limit: 2, atOnce: 2, now: () => NOW + 5000 }), 2);
	assert.equal(count("SELECT count(*) AS n FROM ns_due"), 1);
	assert.equal(await revisionLookups(store, net, Infinity,
	    { now: () => NOW + 6000 }), 1);
	assert.equal(count("SELECT count(*) AS n FROM ns_due"), 0);
	assert.equal(count("SELECT count(*) AS n FROM dns_lookups WHERE " +
	    "serial = 2026122000"), 3);
	assert.deepEqual([...await store.lookupsFor(2026122000, NOW)].sort(),
	    [["a.root-servers.net", []], ["ns1.example", ["192.0.2.1"]]],
	    "its own, answered, and nothing else");
	assert.deepEqual([...await store.lookupsFor(2026121900, NOW)].sort(),
	    [["a.root-servers.net", []], ["ns1.example", ["192.0.2.7"]]],
	    "a revision with none: each name's first in the window, any kind");
	/* Worked out before its lookups: once more after the last of them. */
	d.db.prepare("INSERT INTO changes (serial, previous, fetched_at, " +
	    "computed_at, tlds, changed, apex, added, removed, rrsig_added, " +
	    "rrsig_removed, nsec_added, nsec_removed, summary, error, events, " +
	    "compliance) VALUES (?1, NULL, ?2, ?3, 0, 0, 0, 0, 0, 0, 0, 0, 0, " +
	    "'', NULL, 0, 15)").run(2026122000, NOW, NOW + 2000);
	d.db.prepare("INSERT INTO stats (serial, tlds, cc, generic, special, " +
	    "test, idn, signed, algorithms, digests, keys) VALUES (2026122000, " +
	    "0, 0, 0, 0, 0, 0, 0, '{}', '{}', '[]')").run();
	const pending = async () => (await store.pending(10)).map((k) =>
	    k.serial).filter((s) => s === 2026122000);
	now = NOW + 7000;
	assert.deepEqual(await pending(), [2026122000]);
	d.db.prepare("INSERT INTO ns_due (serial, name) VALUES (2026122000, " +
	    "'x.example')").run();
	assert.deepEqual(await pending(), [], "not while any is still due");
	d.db.prepare("DELETE FROM ns_due").run();
	d.db.prepare("UPDATE changes SET computed_at = ?1").run(NOW + 7000);
	assert.deepEqual(await pending(), [], "and only once");
});

test("A revision that cannot be read is left for the next run", async (t) => {
	let d;
	try {
		d = await database();
	} catch {
		t.skip("node:sqlite needs Node.js 22.13 or later");
		return;
	}
	const bucket = new MemoryBucket();
	const store = new CloudStore(d.d1, bucket as any);
	d.db.prepare("INSERT INTO revisions (serial, sha256, kind, source, " +
	    "fetched_at, size, verified, detail, zonemd, anchor, provenance, " +
	    "object, quarantined) VALUES (2026122000, 'a', 'zone', 's', 0, 1, 1, " +
	    "'', NULL, NULL, 'p', 'zones/2026/2026122000.zone.gz', 0)").run();
	const { gzip } = await import("../src/store.ts");
	await bucket.put("zones/2026/2026122000.zone.gz",
	    await gzip(enc("this is not ( a zone\n")));
	await share([quiet(glueStep(store, NOW))]);
	const count = (sql: string) =>
	    (d.db.prepare(sql).get() as { n: number }).n;
	assert.equal(count("SELECT count(*) AS n FROM ns_recorded"), 0);
	assert.notEqual(await store.unrecordedNewest(), null, "offered again");
});

test("What the resolver and Radar send is bounded and checked", async () => {
	/* Valid JSON, so that only its size can refuse it. */
	const big = (n: number) => new Response(`"${"a".repeat(n - 2)}"`);
	assert.equal(((await jsonMax(big(BODY_MAX))) as string).length,
	    BODY_MAX - 2);
	await assert.rejects(jsonMax(big(BODY_MAX + 1)), LookupError);
	await assert.rejects(jsonMax(new Response("{", { status: 200 })),
	    LookupError);
	await assert.rejects(jsonMax(new Response("{}", { status: 500 })),
	    LookupError);
	assert.deepEqual(await jsonMax(new Response('{"a":1}')), { a: 1 });
	const many = Array(RECORDS_MAX + 5).fill({ type: 1, data: "192.0.2.1" });
	assert.equal(dohAnswer({ Status: 0, Answer: many }).records.length,
	    RECORDS_MAX);
	assert.deepEqual(dohAnswer(null), { status: 2, ad: false, records: [] });
	assert.deepEqual(dohAnswer({ Status: 0, AD: true, Answer: [
	    { type: 1, data: "x".repeat(513) }, { type: "1", data: "a" }, 7,
	    { type: 1, data: "192.0.2.1" }] }),
	    { status: 0, ad: true, records: [{ type: 1, data: "192.0.2.1" }] });
	assert.deepEqual(radarMappings({ result: { prefix_origins: [
	    { origin: 64496, prefix: "192.0.2.0/24" },
	    { origin: 1.5, prefix: "192.0.2.0/24" },
	    { origin: 64497, prefix: "not a prefix" }, null] } }),
	    [{ prefix: "192.0.2.0/24", asn: 64496 }]);
	assert.deepEqual(radarMappings("nonsense"), []);
});
