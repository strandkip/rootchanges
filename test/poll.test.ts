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

/* Polling: finding a new revision, fetching it, checking it, filing it. */

import assert from "node:assert/strict";
import { test } from "node:test";
import { poll, checkZone, serialCompare } from "../src/poll.ts";
import { SERVERS, ordered } from "../src/servers.ts";
import { parseZone } from "../src/zone.ts";
import { FakeNet, MemoryStore, NOW, makeKey, makeKeys, signedZone, enc }
    from "./helpers.ts";

/* The same order every time, so that a test knows which server is asked. */
const SAME = () => 0;
const keys = await makeKeys();
const S1 = 2026121900, S2 = 2026121901;
const z1 = await signedZone(S1, keys);
const z2 = await signedZone(S2, keys, "new.\t172800\tIN\tNS\tns1.example.");

function everyone(net: FakeNet, serial: number | null): void {
	for (const s of SERVERS)
		net.serials.set(s.address, serial);
}

test("A new serial is fetched over HTTP, checked and filed", async () => {
	const net = new FakeNet(), store = new MemoryStore();
	everyone(net, S1);
	net.file = z1;
	const r = await poll(net, store, NOW,
	    { anchors: keys.anchors, random: SAME });
	assert.equal(r.outcome, "filed");
	assert.equal(store.saved.length, 1);
	const { rev, body } = store.saved[0];
	assert.equal(rev.serial, S1);
	assert.equal(rev.kind, "zone");
	assert.equal(rev.verified, true);
	assert.equal(rev.checks, 2);
	assert.equal(rev.anchor, keys.ksk.tag);
	assert.deepEqual(body, enc(z1), "the bytes as served");
	assert.equal(rev.sha256.length, 64);
	assert.equal(net.asked.filter((a) => a.startsWith("soa")).length, 4);
	assert.ok(!net.asked.some((a) => a.startsWith("axfr")));
	assert.equal(store.problems.length, 0);
});

test("Nothing is fetched when the serial is one already held", async () => {
	const net = new FakeNet(), store = new MemoryStore();
	everyone(net, S1);
	net.file = z1;
	await poll(net, store, NOW, { anchors: keys.anchors, random: SAME });
	net.asked = [];
	const r = await poll(net, store, NOW + 900_000,
	    { anchors: keys.anchors, random: SAME });
	assert.equal(r.outcome, "current");
	assert.ok(!net.asked.includes("http"));
	assert.equal(store.saved.length, 1);
});

test("The newest serial any server gives wins; AXFR from one that has it",
    async () => {
		const net = new FakeNet(), store = new MemoryStore();
		everyone(net, S1);
		net.file = z1;
		await poll(net, store, NOW, { anchors: keys.anchors, random: SAME });
		/* One server has the new serial; HTTP has not caught up. */
		const later = NOW + 900_000;
		const hist = await store.history();
		const asked = SERVERS.filter((s) => hist.has(s.address));
		net.serials.set(asked[1].address, S2);
		for (const s of SERVERS) {
			net.transfers.set(s.address, z1);	/* lagging */
		}
		net.transfers.set(asked[1].address, z2);
		net.asked = [];
		const r = await poll(net, store, later,
		    { anchors: keys.anchors, random: SAME });
		assert.equal(r.newest, S2);
		assert.equal(r.outcome, "filed");
		assert.equal(r.filed!.kind, "axfr");
		assert.equal(r.filed!.serial, S2);
		assert.match(r.filed!.source, new RegExp(asked[1].address
		    .replace(/\./g, "\\.")));
		assert.equal(r.filed!.dataSource, asked[1].name,
		    "the server it came from");
		assert.match(r.notes.join(), /still 2026121900/);
		const axfrs = net.asked.filter((a) => a.startsWith("axfr"));
		assert.deepEqual(axfrs, [`axfr ${asked[1].address}`],
		    "no transfer from a server serving what is already held");
	});

test("Servers outside the poll are asked for their SOA before AXFR",
    async () => {
		const net = new FakeNet(), store = new MemoryStore();
		everyone(net, S1);
		const r0 = await poll(net, new MemoryStore(), NOW,
		    { anchors: keys.anchors, random: SAME });
		const polled = r0.serials.map((a) => a.server.address);
		/* One polled server has S2 but will not transfer it. */
		net.serials.set(polled[0], S2);
		/* Of the rest, the first asked has only S1; the second has S2. */
		const rest = ordered(SERVERS, new Map(), NOW, SAME)
		    .filter((s) => !polled.includes(s.address));
		const [stale, other] = rest;
		net.transfers.set(stale.address, z1);
		net.serials.set(other.address, S2);
		net.transfers.set(other.address, z2);
		net.asked = [];
		const r = await poll(net, store, NOW,
		    { anchors: keys.anchors, random: SAME });
		assert.equal(r.outcome, "filed");
		assert.equal(r.filed!.serial, S2);
		assert.deepEqual(net.asked.filter((a) => a.startsWith("axfr")),
		    [`axfr ${polled[0]}`, `axfr ${other.address}`],
		    "a server with an older serial is passed over");
		assert.ok(net.asked.includes(`soa ${stale.address}`));
	});

test("A zone that fails its checks is quarantined, and AXFR tried",
    async () => {
		const net = new FakeNet(), store = new MemoryStore();
		everyone(net, S1);
		net.file = z1.replace("192.0.2.1", "192.0.2.99");
		for (const s of SERVERS)
			net.transfers.set(s.address, z1);
		const r = await poll(net, store, NOW,
		    { anchors: keys.anchors, random: SAME });
		assert.equal(r.outcome, "filed");
		assert.equal(r.filed!.kind, "axfr");
		assert.equal(store.quarantined.length, 1);
		assert.equal(store.quarantined[0].rev.verified, false);
		assert.equal(store.quarantined[0].rev.checks, 0);
		assert.match(store.quarantined[0].rev.detail, /does not match/);
		assert.match(store.problems[0].text, /failed its checks/);
	});

test("A transfer that fails its checks is quarantined; the next is tried",
    async () => {
		const net = new FakeNet(), store = new MemoryStore();
		everyone(net, S1);
		const r0 = await poll(net, new MemoryStore(), NOW,
		    { anchors: keys.anchors, random: SAME });
		const polled = r0.serials.map((a) => a.server.address);
		net.transfers.set(polled[0], z1.replace("192.0.2.1", "192.0.2.99"));
		net.transfers.set(polled[1], z1);
		net.asked = [];
		const r = await poll(net, store, NOW,
		    { anchors: keys.anchors, random: SAME });
		assert.equal(r.outcome, "filed");
		assert.match(r.filed!.source, new RegExp(polled[1]
		    .replace(/\./g, "\\.")));
		assert.equal(store.quarantined.length, 1);
		assert.equal(store.quarantined[0].rev.kind, "axfr");
		assert.match(store.problems[0].text, /failed its checks/);
	});

test("Expired signatures are a failed check", async () => {
	const net = new FakeNet(), store = new MemoryStore();
	everyone(net, S1);
	net.file = z1;
	const r = await poll(net, store, Date.UTC(2027, 1, 1),
	    { anchors: keys.anchors, random: SAME });
	assert.equal(r.outcome, "failed");
	assert.equal(store.saved.length, 0);
	assert.equal(store.quarantined.length, 1);
	assert.match(store.quarantined[0].rev.detail, /not current/);
});

test("The real root anchors do not vouch for a test zone", async () => {
	const c = await checkZone(parseZone(z1), NOW);
	assert.equal(c.verified, false);
	assert.match(c.detail, /trust anchor/);
});

test("When no server answers, a problem is recorded", async () => {
	const net = new FakeNet(), store = new MemoryStore();
	everyone(net, null);
	const r = await poll(net, store, NOW,
	    { anchors: keys.anchors, random: SAME });
	assert.equal(r.outcome, "failed");
	assert.equal(r.newest, null);
	assert.match(store.problems[0].text, /no server answered/);
	assert.ok(!net.asked.includes("http"));
	for (const a of r.serials)
		assert.equal(store.hist.get(a.server.address)?.lastError,
		    "SOA: connection refused");
});

test("When nothing will transfer, the poll fails and says why",
    async () => {
		const net = new FakeNet(), store = new MemoryStore();
		everyone(net, S1);
		const r = await poll(net, store, NOW,
		    { anchors: keys.anchors, random: SAME });
		assert.equal(r.outcome, "failed");
		assert.match(store.problems[0].text, /could not fetch 2026121900/);
		assert.equal(net.asked.filter((a) => a.startsWith("axfr")).length,
		    4, "at most four transfers a poll");
	});

test("A revoked key's signature over ZONEMD is not taken", async () => {
	const k = { ...keys, zsk: await makeKey(256 | 128) };
	const z = await signedZone(S1, k);
	const c = await checkZone(parseZone(z), NOW, k.anchors);
	assert.equal(c.verified, false);
	assert.match(c.detail, /no valid signature over the ZONEMD/);
	const ok = await checkZone(parseZone(await signedZone(S1, keys)), NOW,
	    keys.anchors);
	assert.equal(ok.verified, true);
});

test("Serial numbers compare as RFC 1982 says", () => {
	assert.equal(serialCompare(1, 2), -1);
	assert.equal(serialCompare(2, 1), 1);
	assert.equal(serialCompare(0xffffffff, 0), -1);
	assert.equal(serialCompare(5, 5), 0);
});
