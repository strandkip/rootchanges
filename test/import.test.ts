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

/* tools/import, from a clone to the inbox and on through the Worker. */

import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync,
    writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fileInbox } from "../src/inbox.ts";
import { CloudStore } from "../src/store.ts";
import { gzipSync } from "node:zlib";
import { parseZone } from "../src/zone.ts";
import { baseZone, database, fullySigned, journal, makeKeys, MemoryBucket,
    NOW } from "./helpers.ts";

function git(dir: string, ...args: string[]) {
	execFileSync("git", ["-C", dir, "-c", "user.name=t", "-c",
	    "user.email=t@example.org", ...args], { stdio: "ignore" });
}

test("A clone of root-zone-history goes into the inbox and is filed",
    async (t) => {
	let d;
	try {
		d = await database();
		execFileSync("git", ["--version"], { stdio: "ignore" });
	} catch {
		t.skip("needs node:sqlite (Node.js 22.13 or later) and git");
		return;
	}
	const keys = await makeKeys();
	const top = mkdtempSync(join(tmpdir(), "import-test-"));
	t.after(() => rmSync(top, { recursive: true, force: true }));
	const repo = join(top, "repo");
	const zones: [string, string][] = [
		["archive/2009/root.2009010100.zone", baseZone(2009010100)],
		["archive/2015/root.2015010105.zone",
		    await fullySigned(2015010105, keys)],
		["archive/2016/root.2016010100.zone", baseZone(2016010100)],
		["archive/2015/notes.txt", "not a zone"],
		["root.zone", baseZone(2016010100)],
	];
	for (const [p, z] of zones) {
		mkdirSync(join(repo, p, ".."), { recursive: true });
		writeFileSync(join(repo, p), z);
	}
	git(repo, "init", "-q");
	git(repo, "add", ".");
	git(repo, "commit", "-q", "-m", "zones");
	const out = join(top, "out");
	const run = (...args: string[]) => spawnSync("sh",
	    ["tools/import", ...args], { encoding: "utf-8" });
	const r = run("-o", out, "-P", "2", "root-zone-history", repo,
	    "2009010100", "2015123199");
	assert.equal(r.status, 0, r.stderr);
	assert.equal(r.stderr, "import: 2 zones from root-zone-history\n");
	const dir = join(out, "inbox", "root-zone-history");
	assert.deepEqual(readdirSync(dir).sort(), ["root.2009010100.json",
	    "root.2009010100.zone.gz", "root.2015010105.json",
	    "root.2015010105.zone.gz"], "only the range, only zones");
	const side = JSON.parse(readFileSync(join(dir, "root.2015010105.json"),
	    "utf-8"));
	assert.equal(side.fetchedAt, Date.UTC(2015, 0, 1, 5),
	    "YYYYMMDDNN is NN:00 UTC that day");
	assert.match(side.provenance, /^github\.com\/kjd\/root-zone-history at [0-9a-f]{40}, archive\/2015\/root\.2015010105\.zone, dated by its serial$/);

	/* And through the Worker, as R2 would hand them over. */
	const bucket = new MemoryBucket();
	for (const f of readdirSync(dir))
		await bucket.put(`inbox/root-zone-history/${f}`,
		    new Uint8Array(readFileSync(join(dir, f))));
	const store = new CloudStore(d.d1, bucket as any);
	/* Out of time: nothing is begun, and the inbox keeps it all. */
	assert.equal(await fileInbox(store, NOW, { anchors: keys.anchors,
	    until: Date.now() - 1 }), 0);
	assert.equal(d.db.prepare("SELECT count(*) AS n FROM revisions")
	    .get().n, 0);
	assert.equal(await fileInbox(store, NOW, { anchors: keys.anchors }), 2);
	assert.deepEqual(d.db.prepare("SELECT serial, origin, checks, " +
	    "quarantined, fetched_at FROM revisions ORDER BY serial").all()
	    .map((x: any) => ({ ...x })), [
		{ serial: 2009010100, origin: "root-zone-history", checks: 0,
		    quarantined: 0, fetched_at: Date.UTC(2009, 0, 1) },
		{ serial: 2015010105, origin: "root-zone-history", checks: 1,
		    quarantined: 0, fetched_at: Date.UTC(2015, 0, 1, 5) },
	]);
	assert.deepEqual(d.db.prepare("SELECT text FROM problems").all(), []);

	/* Refusals. */
	assert.equal(run("-o", out, "nobody", repo).status, 1);
	assert.equal(run("-o", out, "-P", "x", "root-zone-history", repo)
	    .status, 2);
	assert.equal(run("-o", out, "root-zone-history").status, 2);
	for (const [f, l] of [["2019", "2019013199"], ["2019010100", "2019"],
	    ["2019010100", "2016070100"]])
		assert.equal(run("-o", out, "root-zone-history", repo, f, l)
		    .status, 2, `${f} to ${l}`);
	assert.notEqual(run("-o", out, "tldr", join(out, "no-such-repo"))
	    .status, 0, "git failing is not an empty history");
	const env = { ...process.env, CLOUDFLARE_API_TOKEN: "",
	    CLOUDFLARE_ACCOUNT_ID: "" };
	assert.notEqual(spawnSync("sh", ["tools/import", "root-zone-history",
	    repo], { env }).status, 0, "uploading needs the credentials");
});

test("From a clone without contents, only the years asked for are fetched",
    async (t) => {
	try {
		execFileSync("git", ["--version"], { stdio: "ignore" });
	} catch {
		t.skip("needs git");
		return;
	}
	const top = mkdtempSync(join(tmpdir(), "import-test-"));
	t.after(() => rmSync(top, { recursive: true, force: true }));
	const repo = join(top, "repo");
	for (const [p, z] of [
		["archive/1993/root.19930311.zone", baseZone(19930311)],
		["archive/1993/root.19930231.zone", baseZone(19930231)],
		["archive/1994/root.19940229.zone", baseZone(19940229)],
		["archive/2009/root.2009010100.zone", baseZone(2009010100)],
		["archive/2010/root.2010010100.zone", baseZone(2010010100)],
		["archive/2011/root.2011010100.zone", baseZone(2011010100)],
		["archive/0/README", "not a year"],
	]) {
		mkdirSync(join(repo, p, ".."), { recursive: true });
		writeFileSync(join(repo, p), z);
	}
	git(repo, "init", "-q");
	git(repo, "config", "uploadpack.allowFilter", "true");
	git(repo, "add", ".");
	git(repo, "commit", "-q", "-m", "zones");
	const clone = join(top, "clone");
	execFileSync("git", ["clone", "-q", "--filter=blob:none",
	    "--no-checkout", `file://${repo}`, clone], { stdio: "ignore" });
	const missing = () => execFileSync("git", ["-C", clone, "rev-list",
	    "--objects", "--missing=print", "HEAD"], { encoding: "utf-8" })
	    .split("\n").filter((l) => l.startsWith("?")).length;
	assert.equal(missing(), 7, "nothing fetched yet");
	const out = join(top, "out");
	const run = (...args: string[]) => spawnSync("sh",
	    ["tools/import", "-o", out, "root-zone-history", clone, ...args],
	    { encoding: "utf-8" });
	const r = run("2010000000", "2010123199");
	assert.equal(r.status, 0, r.stderr);
	assert.deepEqual(readdirSync(join(out, "inbox", "root-zone-history")),
	    ["root.2010010100.json", "root.2010010100.zone.gz"]);
	assert.equal(missing(), 6, "only 2010's zone was fetched");
	/* In one go, by checking out that year and no other. */
	assert.deepEqual(readdirSync(join(clone, "archive")), ["2010"]);
	/* A range with no years in it says so, rather than reading none. */
	const none = run("2020000000", "2020123199");
	assert.equal(none.status, 1);
	assert.match(none.stderr, /no years from 2020000000 to 2020123199/);
	/* Everything, by default: every year, and nothing that is not one. */
	assert.equal(run().status, 0);
	assert.deepEqual(readdirSync(join(clone, "archive")).sort(),
	    ["1993", "1994", "2009", "2010", "2011"]);
	const old = JSON.parse(readFileSync(join(out, "inbox",
	    "root-zone-history", "root.19930311.json"), "utf-8"));
	assert.equal(old.fetchedAt, Date.UTC(1993, 2, 11), "dated by its serial");
	assert.ok(!existsSync(join(out, "inbox", "root-zone-history",
	    "root.19930231.json")), "31 February is no day");
	assert.ok(!existsSync(join(out, "inbox", "root-zone-history",
	    "root.19940229.json")), "1994 was no leap year");
	/* A range must be ten digits, and says how to take 1993. */
	const short = run("19930311");
	assert.equal(short.status, 2);
	assert.match(short.stderr, /a range from 0 takes YYYYMMDD serials too/);
});

/* dig's output for a zone transfer: comments, and the SOA again at the end. */
function dig(server: string, zone: string, reverse = false): string {
	const lines = zone.trim().split("\n");
	const soa = lines[0];
	const rest = reverse ? lines.slice(1).reverse() : lines.slice(1);
	return [`; <<>> DiG 9.9.5 <<>> AXFR . @${server}`, ";; global options: +cmd",
	    soa, ...rest, soa, ""].join("\n");
}

test("TLDR's history: one copy of each serial's records from each server",
    async (t) => {
	let d;
	try {
		d = await database();
		execFileSync("git", ["--version"], { stdio: "ignore" });
	} catch {
		t.skip("needs node:sqlite (Node.js 22.13 or later) and git");
		return;
	}
	const top = mkdtempSync(join(tmpdir(), "import-test-"));
	t.after(() => rmSync(top, { recursive: true, force: true }));
	const repo = join(top, "repo");
	mkdirSync(join(repo, "archives", "root"), { recursive: true });
	git(repo, "init", "-q");
	const commit = (when: string, files: [string, string][]) => {
		for (const [server, text] of files)
			writeFileSync(join(repo, "archives", "root",
			    `${server}.zone`), text);
		writeFileSync(join(repo, "README"), when);
		git(repo, "add", ".");
		execFileSync("git", ["-C", repo, "-c", "user.name=t", "-c",
		    "user.email=t@example.org", "commit", "-q", "-m", when],
		    { stdio: "ignore", env: { ...process.env,
		    GIT_COMMITTER_DATE: when, GIT_AUTHOR_DATE: when } });
	};
	const b = "b.root-servers.net", k = "k.root-servers.net";
	commit("2016-07-14T01:00:00Z", [[b, dig(b, baseZone(2016071400))],
	    [k, dig(k, baseZone(2016071400), true)]]);
	/* k again, the same records in the first order: a new version. */
	commit("2016-07-14T04:00:00Z", [[k, dig(k, baseZone(2016071400))]]);
	/* A new serial; b's copy has a record k's has not. */
	commit("2016-07-14T13:00:00Z", [[b, dig(b, baseZone(2016071401,
	    "extra.\t172800\tIN\tNS\tns1.example."))],
	    [k, dig(k, baseZone(2016071401))]]);
	/* k first, b later: a copy from each. */
	commit("2016-07-15T05:00:00Z", [[k, dig(k, baseZone(2016071500))]]);
	commit("2016-07-15T06:00:00Z", [[b, dig(b, baseZone(2016071500))]]);
	/* Out of the range asked for. */
	commit("2016-07-20T01:00:00Z", [[b, dig(b, baseZone(2016072000))]]);
	/* Not a root server's file, and not a zone. */
	writeFileSync(join(repo, "archives", "root", "notes.txt"), "no");
	commit("2016-07-14T14:00:00Z", [[k, "; <<>> DiG <<>> AXFR\n;; failed\n"]]);

	const out = join(top, "out");
	const r = spawnSync("sh", ["tools/import", "-o", out, "tldr", repo,
	    "2016071400", "2016071999"], { encoding: "utf-8" });
	assert.equal(r.status, 0, r.stderr);
	assert.equal(r.stderr, "import: 6 zones from tldr\n");
	const dir = join(out, "inbox", "tldr");
	const names = readdirSync(dir).filter((f) => f.endsWith(".json")).sort();
	assert.equal(names.length, 6);
	const side = new Map(names.map((f) => {
		const [, serial, , letter] = f.split(".");
		return [`${serial} ${letter}`, JSON.parse(readFileSync(join(dir, f),
		    "utf-8"))];
	}));
	assert.deepEqual([...side.keys()].sort(), ["2016071400 b",
	    "2016071400 k", "2016071401 b", "2016071401 k", "2016071500 b",
	    "2016071500 k"], "a copy from each server, whatever the others had");
	for (const f of names)
		assert.match(f, /^root\.20160[0-9]{5}\.[0-9]+-[0-9]+\.[bk]\.json$/);
	const k00 = side.get("2016071400 k");
	assert.equal(k00.fetchedAt, Date.UTC(2016, 6, 14, 1),
	    "the server's earliest copy, dated by its commit");
	assert.equal(k00.source, `AXFR from ${k}, in github.com/mandatoryprogrammer/TLDR`);
	assert.equal(k00.dataSource, k);
	assert.match(k00.provenance, new RegExp("^github\\.com/" +
	    "mandatoryprogrammer/TLDR commit [0-9a-f]{40}, archives/root/" +
	    `${k}\\.zone, dated by its commit; these records came from ${k} ` +
	    "2 times$"), "order and comments do not matter");
	assert.match(side.get("2016071400 b").provenance,
	    new RegExp(`these records came from ${b} once$`));
	assert.equal(side.get("2016071400 b").dataSource, b);
	assert.equal(side.get("2016071500 k").fetchedAt, Date.UTC(2016, 6, 15, 5));
	assert.equal(side.get("2016071500 b").fetchedAt, Date.UTC(2016, 6, 15, 6));

	/* Through the Worker: every server's copy is kept, as its own. */
	const bucket = new MemoryBucket();
	for (const f of readdirSync(dir))
		await bucket.put(`inbox/tldr/${f}`,
		    new Uint8Array(readFileSync(join(dir, f))));
	const store = new CloudStore(d.d1, bucket as any);
	assert.equal(await fileInbox(store, NOW), 6);
	assert.deepEqual(d.db.prepare("SELECT serial, data_source AS ds FROM " +
	    "revisions WHERE origin = 'tldr' ORDER BY serial, ds").all()
	    .map((x: any) => `${x.serial} ${x.ds}`), [`2016071400 ${b}`,
	    `2016071400 ${k}`, `2016071401 ${b}`, `2016071401 ${k}`,
	    `2016071500 ${b}`, `2016071500 ${k}`]);
	assert.deepEqual(d.db.prepare("SELECT text FROM problems").all(), []);
});

test("saveroot's history: one copy of each serial's records, from a server not named",
    async (t) => {
	let d;
	try {
		d = await database();
		execFileSync("git", ["--version"], { stdio: "ignore" });
	} catch {
		t.skip("needs node:sqlite (Node.js 22.13 or later) and git");
		return;
	}
	const top = mkdtempSync(join(tmpdir(), "import-test-"));
	t.after(() => rmSync(top, { recursive: true, force: true }));
	const repo = join(top, "repo");
	mkdirSync(join(repo, "journal"), { recursive: true });
	git(repo, "init", "-q");
	const commit = (when: string, text: string, other = "root") => {
		writeFileSync(join(repo, other), text);
		git(repo, "add", ".");
		execFileSync("git", ["-C", repo, "-c", "user.name=t", "-c",
		    "user.email=t@example.org", "commit", "-q", "-m", when],
		    { stdio: "ignore", env: { ...process.env,
		    GIT_COMMITTER_DATE: when, GIT_AUTHOR_DATE: when } });
	};
	/* As saveroot has it: dig's records, SOA first and last, no comments. */
	const axfr = (zone: string, reverse = false) => {
		const lines = zone.trim().split("\n");
		const rest = reverse ? lines.slice(1).reverse() : lines.slice(1);
		return [lines[0], ...rest, lines[0], ""].join("\n");
	};
	commit("2014-03-05T22:15:49Z", axfr(baseZone(2014030501)));
	/* The same records again, reordered: counted, not filed again. */
	commit("2014-03-06T13:16:08Z", axfr(baseZone(2014030501), true));
	commit("2014-03-06T17:33:05Z", axfr(baseZone(2014030600)));
	/* Not the root file. */
	commit("2014-03-06T18:00:00Z", "not a zone", "journal/x");
	/* A copy known to be corrupt, left out by -x. */
	commit("2014-03-06T19:00:00Z", axfr(baseZone(2014030601)));
	const corrupt = execFileSync("git", ["-C", repo, "rev-parse", "HEAD"],
	    { encoding: "utf-8" }).trim();
	commit("2014-03-06T20:00:00Z", axfr(baseZone(2014030600)));
	/* A serial in the YYYYMMDD form of 1993 and 1994 is taken too. */
	commit("2014-03-06T21:00:00Z", axfr(baseZone(19940810)));

	const out = join(top, "out");
	const r = spawnSync("sh", ["tools/import", "-o", out, "-x", corrupt,
	    "saveroot", repo], { encoding: "utf-8" });
	assert.equal(r.status, 0, r.stderr);
	assert.equal(r.stderr, "import: 3 zones from saveroot\n");
	const dir = join(out, "inbox", "saveroot");
	const names = readdirSync(dir).filter((f) => f.endsWith(".json")).sort();
	for (const f of names)
		assert.match(f, /^root\.(20140[0-9]{5}|19940810)\.[0-9]+-[0-9]+\.json$/);
	const first = JSON.parse(readFileSync(join(dir, names[1]), "utf-8"));
	assert.deepEqual({ ...first, provenance: undefined }, {
		source: "AXFR, in github.com/fanf2/saveroot",
		fetchedAt: Date.UTC(2014, 2, 5, 22, 15, 49),
		dataSource: "unknown", provenance: undefined });
	assert.match(first.provenance, new RegExp("^github\\.com/fanf2/" +
	    "saveroot commit [0-9a-f]{40}, root, dated by its commit; " +
	    "these records came 2 times$"));

	const bucket = new MemoryBucket();
	for (const f of readdirSync(dir))
		await bucket.put(`inbox/saveroot/${f}`,
		    new Uint8Array(readFileSync(join(dir, f))));
	const store = new CloudStore(d.d1, bucket as any);
	assert.equal(await fileInbox(store, NOW), 3);
	assert.deepEqual(d.db.prepare("SELECT serial, data_source AS ds FROM " +
	    "revisions WHERE origin = 'saveroot' ORDER BY serial").all()
	    .map((x: any) => `${x.serial} ${x.ds}`),
	    ["19940810 unknown", "2014030501 unknown", "2014030600 unknown"]);
	assert.deepEqual(d.db.prepare("SELECT text FROM problems").all(), []);
	assert.deepEqual({ ...d.db.prepare("SELECT usable, derived FROM sources " +
	    "WHERE name = 'saveroot'").get() }, { usable: 1, derived: 0 },
	    "shown, but nothing derived from it offered");
});

test("saveroot's journal is kept, and rebuilt into zones for the inbox",
    async (t) => {
	let d;
	try {
		d = await database();
		execFileSync("git", ["--version"], { stdio: "ignore" });
	} catch {
		t.skip("needs node:sqlite (Node.js 22.13 or later) and git");
		return;
	}
	const top = mkdtempSync(join(tmpdir(), "import-test-"));
	t.after(() => rmSync(top, { recursive: true, force: true }));
	const one = (line: string) => parseZone(baseZone(1) + line + "\n").pop()!;
	const net = one("net.\t172800\tIN\tNS\tns1.example.");
	const org = one("org.\t172800\tIN\tNS\tns1.example.");
	const gz = gzipSync(journal([[2005072701, 2005072800, [], [net]],
	    [2005072800, 2005072801, [net], [org]]]));
	const half = Math.floor(gz.length / 2);

	const repo = join(top, "saveroot"), bases = join(top, "kjd");
	mkdirSync(join(repo, "journal"), { recursive: true });
	writeFileSync(join(repo, "journal", "root.jnl.gz.00"),
	    gz.subarray(0, half));
	writeFileSync(join(repo, "journal", "root.jnl.gz.01"),
	    gz.subarray(half));
	writeFileSync(join(repo, "root"), baseZone(2014030501));
	mkdirSync(join(bases, "archive", "2005"), { recursive: true });
	writeFileSync(join(bases, "archive", "2005", "root.2005072701.zone"),
	    baseZone(2005072701));
	for (const r of [repo, bases]) {
		git(r, "init", "-q");
		git(r, "add", ".");
		git(r, "commit", "-q", "-m", "files");
	}
	const out = join(top, "out");
	const run = (...args: string[]) => spawnSync("sh",
	    ["tools/import", "-o", out, ...args], { encoding: "utf-8" });
	assert.equal(run("saveroot-journal", repo).status, 2, "needs -b");
	const r = run("-b", bases, "saveroot-journal", repo);
	assert.equal(r.status, 0, r.stderr);
	assert.match(r.stderr, /import: 2 zones from saveroot-journal\n$/);

	/* The pieces as received. */
	const commit = execFileSync("git", ["-C", repo, "rev-parse", "HEAD"],
	    { encoding: "utf-8" }).trim();
	const kept = join(out, "journals", "saveroot-journal", commit);
	assert.deepEqual(readdirSync(kept), ["root.jnl.gz.00", "root.jnl.gz.01"]);
	assert.deepEqual(readFileSync(join(kept, "root.jnl.gz.01")),
	    Buffer.from(gz.subarray(half)));

	const dir = join(out, "inbox", "saveroot-journal");
	assert.deepEqual(readdirSync(dir).sort(), ["root.2005072800.journal.json",
	    "root.2005072800.journal.zone.gz", "root.2005072801.journal.json",
	    "root.2005072801.journal.zone.gz"], "not the base itself");
	const side = JSON.parse(readFileSync(join(dir,
	    "root.2005072801.journal.json"), "utf-8"));
	assert.equal(side.fetchedAt, Date.UTC(2005, 6, 28, 1));
	assert.match(side.provenance, /^rebuilt: github\.com\/kjd\/root-zone-history's archive\/2005\/root\.2005072701\.zone \(SHA-256 [0-9a-f]{64}\), with changes 1 to 2 of the journal in github\.com\/fanf2\/saveroot journal\/ \(SHA-256 of the whole, gunzipped, [0-9a-f]{64}\) applied, dated by its serial$/);

	/* Through the Worker: shown, unknown, unchecked. */
	const bucket = new MemoryBucket();
	for (const f of readdirSync(dir))
		await bucket.put(`inbox/saveroot-journal/${f}`,
		    new Uint8Array(readFileSync(join(dir, f))));
	const store = new CloudStore(d.d1, bucket as any);
	assert.equal(await fileInbox(store, NOW), 2);
	assert.deepEqual(d.db.prepare("SELECT serial, data_source AS ds, " +
	    "checks FROM shown WHERE origin = 'saveroot-journal' ORDER BY " +
	    "serial").all().map((x: any) => `${x.serial} ${x.ds} ${x.checks}`),
	    ["2005072800 unknown 0", "2005072801 unknown 0"]);
	assert.deepEqual(d.db.prepare("SELECT text FROM problems").all(), []);
});
