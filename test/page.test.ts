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

/* The front page, and where revisions are kept. */

import assert from "node:assert/strict";
import { test } from "node:test";
import { coverage } from "../src/coverage.ts";
import { ICONS } from "../src/icons.ts";
import { archivePage, archiveText, byRecent, coveragePage, coverageTextPage,
    compliancePage, complianceText, CSP, eventsPage, eventsText, frontPage,
    historyPage, historyText, notable, revisionPage, revisionText, sourcesPage, sourcesTextPage, textPage,
    THEME_PAGES, themeOf, todayPage, todayText } from "../src/page.ts";
import { typeBar } from "../src/size.ts";
import { CHECKS, summarise, windowDays } from "../src/compliance.ts";
import { type Revision } from "../src/poll.ts";
import { SERVERS } from "../src/servers.ts";
import { gzip, objectKey } from "../src/store.ts";
import { gunzipSync } from "node:zlib";

const rev = (serial: number, kind: "zone" | "axfr"): Revision => ({
	serial, sha256: "ab".repeat(32), kind, source: "x", fetchedAt: 0,
	size: 1, verified: true, checks: 2, detail: "", zonemd: null, anchor: null,
	provenance: "fetched", origin: "rootchanges", dataSource: "www.internic.net",
});

test("Revisions are kept by year and serial", () => {
	assert.equal(objectKey(rev(2026121900, "zone"), true, false),
	    "zones/2026/2026121900.zone.gz");
	assert.equal(objectKey(rev(2026121900, "axfr"), true, false),
	    "zones/2026/2026121900.axfr.gz");
	assert.equal(objectKey(rev(2026121900, "zone"), false, false),
	    "zones/2026/2026121900-abababababababab.zone.gz");
	assert.equal(objectKey(rev(2026121900, "zone"), true, true),
	    `quarantine/2026121900-${"ab".repeat(32)}.zone.gz`);
	assert.equal(objectKey(rev(42, "zone"), true, false),
	    "zones/other/42.zone.gz");
	assert.equal(objectKey(rev(19930311, "zone"), true, false),
	    "zones/1993/19930311.zone.gz", "YYYYMMDD");
	assert.equal(objectKey(rev(930311, "zone"), true, false),
	    "zones/1993/930311.zone.gz", "YYMMDD, as in 1993");
	assert.equal(objectKey(rev(700101, "zone"), true, false),
	    "zones/other/700101.zone.gz");
	assert.equal(objectKey(rev(199303111, "zone"), true, false),
	    "zones/other/199303111.zone.gz");
});

test("gzip round trips", async () => {
	const b = new TextEncoder().encode(". 1 IN SOA x. y. 1 2 3 4 5\n");
	assert.deepEqual(new Uint8Array(gunzipSync(await gzip(b))), b);
});

const data = {
	revisions: [{ serial: 2026121900, kind: "zone",
	    source: "<script>alert(1)</script>", fetchedAt: Date.UTC(2026, 11,
	    19, 12), size: 2_300_000, verified: true, checks: 2, confidence: 5, agreeing: 1,
	    content: null,
	    detail: "",
	    object: "zones/2026/2026121900.zone.gz", quarantined: false }],
	count: 1,
	servers: SERVERS.map((server) => ({ server, h: undefined })),
	problems: [{ at: 0, text: "a & b" }],
	changes: new Map(),
	coverage: coverage([], 0),
	size: [],
	signing: [], keys: [], events: [], said: new Map(), compliance: null,
	now: 0,
};
const page = archivePage(data);
const text = archiveText({ ...data, revisions: [{ ...data.revisions[0],
    source: "a|b\nc" }], problems: [{ at: 0, text: "x\ny" }] });

test("The archive escapes what it shows and runs no script", () => {
	assert.ok(!/<script/i.test(page));
	assert.match(page, /&lt;script&gt;/);
	assert.match(page, /a &amp; b/);
	assert.match(page, /href="\/zones\/2026\/2026121900.zone.gz"/);
	assert.match(CSP, /default-src 'none'/);
	assert.ok(!/script-src/.test(CSP));
});

test("The archive gets E and F right", () => {
	assert.match(page, /Cloudflare provides additional infrastructure that\s+supports them/);
	assert.match(page, /E is run by NASA, F by ISC/);
	assert.ok(!/Cloudflare (runs|operates)/.test(page));
});

test("The text page says the same, for robots", () => {
	assert.match(page, /<link rel="alternate" type="text\/plain" href="\/archive.txt">/);
	assert.match(text, /^# The archive\n/);
	assert.match(text, /\| 2026121900 \| 2026-12-19 12:00 UTC \| 5 \(ZONEMD and DNSSEC\) \| not worked out yet \| a b c \| 2300000 \| https:\/\/rootchanges.org\/2026121900.txt \| https:\/\/rootchanges.org\/zones\/2026\/2026121900.zone.gz \|/);
	assert.match(text, /^- 1970-01-01 00:00 UTC: x y$/m);
	assert.match(text, /\| a.root-servers.net \| 198.41.0.4 \|  \| not yet asked \|/);
	assert.match(text, /Cloudflare provides additional infrastructure\s+that supports them/);
	assert.match(text, /E is run by NASA, F by ISC/);
	assert.match(text, /Source and design: https:\/\/github.com\/strandkip\/rootchanges\./);
});

test("An e-mail address appears only when there is one", () => {
	const html = frontPage(data, "someone@example.org");
	assert.match(html, /suggestions: <a href="mailto:someone@example.org">someone@example.org<\/a>\./);
	assert.match(textPage(data, "someone@example.org"),
	    /suggestions: someone@example.org\.$/m);
	assert.ok(!/mailto:/.test(frontPage(data, "")));
	assert.match(textPage(data, ""), /\/issues\.$/m);
});

test("Pages say who makes the root zone, and that this is neither", () => {
	const words = /Root zone production is a shared responsibility of the IANA Functions Operator and the Root Zone Maintainer\. The Root Zone Museum is an independent plaything and is not affiliated with or operated by either of those organisations\. Source and design/;
	for (const html of [page, frontPage(data), compliancePage(data)])
		assert.match(html, new RegExp("<footer>\\s*<p>" + words.source));
	for (const text of [textPage(data, ""), archiveText(data)])
		assert.match(text, words);
	assert.ok(!/published by IANA/.test(page + textPage(data, "")));
});

test("Pages say the analysis and visualisations are under CC BY 4.0", () => {
	for (const html of [page, frontPage(data), todayPage(data),
	    historyPage(data), eventsPage(data), coveragePage(coverage([], 0)),
	    sourcesPage([]), compliancePage(data)]) {
		assert.match(html, /<footer>[^]*Analysis and visualisations © Joe Abley, under the Creative Commons Attribution 4\.0 licence \(<a href="https:\/\/creativecommons\.org\/licenses\/by\/4\.0\/" rel="license">CC BY 4\.0<\/a>\)[^]*with a link to https:\/\/rootchanges\.org\/\. The root zone and the archived files are not covered; each source's own terms apply\. Where there is no copyright, none is claimed\.[^]*<\/footer>/);
	}
	for (const text of [textPage(data, ""), archiveText(data),
	    todayText(data), historyText(data), eventsText(data),
	    coverageTextPage(coverage([], 0)), sourcesTextPage([]),
	    complianceText(data)])
		assert.match(text, /\n\nAnalysis and visualisations © Joe Abley, under .*The root zone and the archived files are not covered; each source's own terms apply\. Where there is no copyright, none is claimed\. The licence: https:\/\/creativecommons\.org\/licenses\/by\/4\.0\/\n$/);
});

test("The servers are listed most recently asked first", () => {
	const servers = SERVERS.map((server, i) => ({ server, h: i === 0 ?
	    { lastOk: 2000, lastSerial: 2026121900 } : i === 5 ?
	    { lastFail: 3000, lastError: "timed out" } : i === 9 ?
	    { lastOk: 1000 } : i === 10 ? { lastOk: 1000, lastFail: 2500 } :
	    undefined }));
	const order = byRecent(servers).map((s) => s.server);
	assert.deepEqual(order.slice(0, 4),
	    [SERVERS[5], SERVERS[10], SERVERS[0], SERVERS[9]]);
	assert.deepEqual(order.slice(4), SERVERS.filter((_, i) =>
	    ![0, 5, 9, 10].includes(i)), "never asked: in list order");
	const p = archivePage({ ...data, servers });
	const sec = p.split("<summary><h2>Servers</h2></summary>")[1]
	    .split("</details>")[0];
	assert.equal((sec.match(/<tr><td>/g) ?? []).length, SERVERS.length);
	assert.ok(sec.indexOf(SERVERS[5].address) <
	    sec.indexOf(SERVERS[0].address));
	assert.doesNotMatch(sec, /<details>/, "one table, nothing folded in it");
	const l = archiveText({ ...data, servers });
	assert.ok(l.indexOf(`| ${SERVERS[5].address} |`) <
	    l.indexOf(`| ${SERVERS[0].address} |`));
});

test("The archive says what changed in each revision", () => {
	const row = { serial: 2026121900, previous: 2026121899, fetched_at: 0,
	    computed_at: 0, tlds: 1, changed: 2, apex: 1, added: 1, removed: 1,
	    rrsig_added: 0, rrsig_removed: 0, nsec_added: 0, nsec_removed: 0, events: null, headline: null, compliance: null,
	    summary: "", error: null as string | null };
	const p = (r: typeof row | null) => archivePage({ ...data,
	    changes: new Map(r === null ? [] : [[r.serial, r]]) });
	assert.match(p(row), /<td>2 delegations changed, the root zone's own records changed<\/td>/);
	assert.match(p({ ...row, error: "x" }), /<td>could not be worked out<\/td>/);
	assert.match(p(null), /<td>not worked out yet<\/td>/);
});

test("The archive and its text say how much is held", () => {
	const c = coverage([{ date: 20261217, n: 2 }, { date: 20261219, n: 1 }],
	    Date.UTC(2026, 11, 19, 12));
	const p = archivePage({ ...data, coverage: c });
	assert.match(p, /<h2>Coverage<\/h2>\n<p>2 days held of the 3 days from 2026-12-17 to 2026-12-19, with 3 revisions\. 1 gap; the longest is 2026-12-18 \(1 day\)\.<\/p>\n<svg class="strip"[^]*<\/svg>\n<p><a href="\/coverage">Coverage in detail<\/a>: every gap/);
	assert.match(archiveText({ ...data, coverage: c }),
	    /## Coverage\n\n2 days held of the 3 days[^\n]*\n\nCoverage in detail, as text: [^\n]*https:\/\/rootchanges.org\/coverage.txt/);
	assert.match(archivePage(data), /<h2>Coverage<\/h2>\n<p>Nothing held yet\./);
});

test("The front page is the seal, the years held and a gull for each theme", () => {
	const front = frontPage(data);
	assert.match(front, /<h1 class="seal"><img src="\/art\/museum\.svg" [^>]*\balt="Root Zone Museum"><\/h1>/);
	const gulls = [...front.matchAll(/<li><a href="([^"]*)" title="[^"]*"><img src="\/art\/([a-z]+)\.svg" width="140" height="140" alt=""><span>([^<]*)<\/span><\/a><\/li>/g)]
	    .map((m) => [m[1], m[2], m[3]]);
	assert.deepEqual(gulls, [["/archive", "archive", "Archive"],
	    ["/today", "today", "Today"], ["/history", "history", "History"],
	    ["/events", "events", "Events"],
	    ["/compliance", "compliance", "Compliance"]]);
	/* The drawings the page uses are exactly those served. */
	assert.deepEqual([...front.matchAll(/src="\/art\/([a-z]+)\.svg"/g)]
	    .map((m) => `/art/${m[1]}.svg`).sort(),
	    Object.keys(ICONS).filter((p) => p.startsWith("/art/")).sort());
	/* Pictures and words: no tables, lists of events or charts but one. */
	assert.doesNotMatch(front, /<table|<svg|<h2/, "nothing held, no bars");
	assert.doesNotMatch(front, /root-servers\.net/);
	assert.doesNotMatch(front, /<nav|class="lede/, "the gulls are the menu");
	assert.match(front, /<\/h1>\n\n<ul class="gulls">/, "and nothing between");
	/* Once something is held, the years held, as one link to the archive, with no words. */
	const c = coverage([{ date: 20251217, n: 2 }, { date: 20261219, n: 1 }],
	    Date.UTC(2026, 11, 19, 12));
	const held = frontPage({ ...data, coverage: c });
	assert.match(held, /<\/h1>\n<p class="years"><a href="\/archive"\ntitle="The archive"><svg class="strip years"[^]*<\/svg><\/a><\/p>\n\n<ul class="gulls">/);
	assert.equal(held.match(/<svg/g)?.length, 1);
	assert.doesNotMatch(held.slice(held.indexOf("<p class=\"years\">"),
	    held.indexOf("<ul class=\"gulls\">")).replace(/<svg[^]*<\/svg>/, ""),
	    /[A-Za-z]{3,}(?![^<]*>)/, "no words outside the picture");
	assert.match(front, /<link rel="alternate" type="text\/plain" href="\/llms.txt">/);
	const l = textPage(data);
	assert.match(l, /^# rootchanges\n/);
	for (const t of ["archive", "today", "history", "events", "compliance"])
		assert.match(l, new RegExp(`\\nhttps://rootchanges\\.org/${t}\\.txt\\n`));
	assert.match(l, /\/sources\.txt and https:\/\/rootchanges\.org\/coverage\.txt/);
});

test("The archive's methodology comes first; revisions, servers and problems are folded", () => {
	const order = [...page.matchAll(/<h2>([^<]*)<\/h2>/g)].map((m) => m[1]);
	assert.deepEqual(order, ["Coverage", "Sources", "Newest revisions",
	    "Servers", "Recent problems"]);
	const folded = [...page.matchAll(/<details class="section">\n<summary><h2>([^<]*)<\/h2><\/summary>/g)]
	    .map((m) => m[1]);
	assert.deepEqual(folded, ["Newest revisions", "Servers",
	    "Recent problems"]);
	assert.doesNotMatch(page, /<details class="section"[^>]*\bopen\b/);
	assert.ok(page.indexOf("Every fifteen minutes") <
	    page.indexOf("<h2>Coverage</h2>"));
});

test("Every page but the front has the gulls as its menu, marking the one it is in", () => {
	const nav = (html: string) => html.match(/<nav[^]*?<\/nav>/)?.[0] ?? "";
	const here = (path: string, name: string) => new RegExp(`<a href="${
	    path}" title="${name}" aria-current="page"><img src="${path === "/" ?
	    "/favicon.svg" : `/art${path}.svg`}" width="56" height="56" alt="${
	    name}"></a>`);
	assert.match(nav(page), here("/archive", "The archive"));
	assert.match(nav(todayPage(data)), here("/today", "The root zone today"));
	assert.match(nav(historyPage(data)), here("/history", "The root zone over time"));
	assert.match(nav(eventsPage(data)), here("/events", "Events"));
	assert.match(nav(coveragePage(coverage([], 0))), here("/archive", "The archive"));
	assert.match(nav(sourcesPage([])), here("/archive", "The archive"));
	assert.match(nav(compliancePage(data)), here("/compliance", "Compliance"));
	const rev = revisionPage({ serial: 2026121901, copies: [], records: null,
	    changes: null, lines: [], said: [], older: 2026121900, newer: null });
	assert.match(nav(rev), here("/archive", "The archive"));
	assert.doesNotMatch(nav(rev), /2026121900/, "neighbours are not the site's menu");
	assert.match(rev, /<\/nav>\n<p class="dim"><a href="\/2026121900">&larr; 2026121900<\/a><\/p>/);
	for (const html of [page, todayPage(data), historyPage(data),
	    eventsPage(data), compliancePage(data)]) {
		const n = nav(html);
		/* Pictures only, each named for those who cannot see it. */
		assert.equal(n.replace(/<[^>]*>/g, "").trim(), "", "no words");
		assert.equal(n.match(/aria-current/g)?.length, 1);
		for (const t of ["/", "/archive", "/today", "/history", "/events",
		    "/compliance"])
			assert.ok(n.includes(`href="${t}"`), t);
		for (const m of n.matchAll(/src="([^"]*)"/g))
			assert.ok(ICONS[m[1]], `${m[1]} is served`);
	}
	assert.equal(nav(frontPage(data)), "");
});

test("A revision too far from the one before says so, with no diff", () => {
	const row = { serial: 2026121900, previous: null, nearest: 2023072501,
	    fetched_at: 0, computed_at: 0, tlds: 1500, changed: 0, apex: 0,
	    added: 0, removed: 0, rrsig_added: 0, rrsig_removed: 0,
	    nsec_added: 0, nsec_removed: 0, events: 0, headline: "",
	    compliance: 0, summary: "s", error: null };
	const rev = revisionPage({ serial: 2026121900, copies: [],
	    records: null, changes: row, lines: [], said: [],
	    older: 2023072501, newer: null });
	assert.match(rev, /<h1>Root zone 2026121900: too far from 2023072501 to compare<\/h1>/);
	assert.match(rev, /<p>The revision before it in the archive, 2023072501, is more than a week earlier, too far back to compare, so no changes are worked out until the revisions between are filed\. It has 1,500 TLDs\.<\/p>/);
	assert.doesNotMatch(rev, /\.diff/);
	assert.equal(notable(row), false);
});

test("A revision's page says what each check found", () => {
	const base = { serial: 2026121901, copies: [], records: null,
	    changes: null, lines: [], said: [], older: null, newer: null };
	const checks = [
		{ check: "glue-dns", verdict: "inconsistent", detail: "glue the " +
		    "DNS does not give: ans1.canar.sd. 196.29.180.14" },
		{ check: "serial", verdict: "consistent", detail: "after 2026121900" },
		{ check: "retired", verdict: "consistent", detail: "unknown check" },
	];
	const html = revisionPage({ ...base, checks });
	assert.match(html, /<h2>Checks<\/h2>\n<p>Each check is held to the references in force on the revision's own date; <a href="\/compliance">Compliance<\/a> has each/);
	assert.match(html, /<tr><th>Check<\/th><th>Whose data<\/th>/);
	assert.match(html, /<tr><td>Serial<\/td><td>Root Zone Maintainer<\/td><td>consistent<\/td><td>after 2026121900<\/td><\/tr>\n<tr><td>Glue and the DNS<\/td><td>TLD managers<\/td><td><span class="bad">inconsistent<\/span><\/td><td>glue the DNS does not give: ans1\.canar\.sd\. 196\.29\.180\.14<\/td><\/tr>/,
	    "by whose data, then in the checks' order");
	assert.doesNotMatch(html, /unknown check/, "only checks still listed");
	const text = revisionText({ ...base, checks });
	assert.match(text, /\n  Glue and the DNS \(TLD managers\): inconsistent; glue the DNS does not give: ans1\.canar\.sd\. 196\.29\.180\.14\n/);
	assert.match(revisionPage(base), /<h2>Checks<\/h2>\n<p>Not checked yet\.<\/p>/);
	assert.match(revisionText(base), /\nChecks: not checked yet\.\n/);
});

test("A revision's churn names only the kinds of record that changed", () => {
	const row = { serial: 2026122000, previous: 2026121901, fetched_at: 0,
	    computed_at: 0, tlds: 1, changed: 0, apex: 0, added: 2795,
	    removed: 2794, rrsig_added: 2792, rrsig_removed: 2792,
	    nsec_added: 0, nsec_removed: 0, events: 0, headline: "",
	    compliance: 0, summary: "s", error: null };
	const page = (c: typeof row) => revisionPage({ serial: c.serial,
	    copies: [], records: null, changes: c, lines: [], said: [],
	    older: null, newer: null });
	assert.match(page(row), /In all, 2,795 records were added and 2,794 removed; of those, 2,792 added and 2,792 removed were signatures \(RRSIG\)\./);
	assert.doesNotMatch(page(row), /NSEC/);
	assert.match(page({ ...row, added: 1, removed: 0, rrsig_added: 0,
	    rrsig_removed: 0 }), /In all, 1 record was added and 0 removed\./);
});

test("Events leave out revisions with nothing to tell", () => {
	const row = { serial: 2026122100, previous: 2026122000, fetched_at: 0,
	    computed_at: 0, tlds: 1, changed: 0, apex: 0, added: 1, removed: 1,
	    rrsig_added: 5, rrsig_removed: 5, nsec_added: 0, nsec_removed: 0, events: null, headline: null, compliance: null,
	    summary: "", error: null as string | null };
	const told = { ...row, serial: 2026122000, previous: 2026121900,
	    changed: 2 };
	const apex = { ...row, serial: 2026121900, previous: 2026121800,
	    apex: 1 };
	assert.equal(notable(row), false, "signatures only");
	assert.equal(notable(told), true);
	assert.equal(notable(apex), true);
	assert.equal(notable({ ...told, previous: null }), false, "the first");
	assert.equal(notable({ ...told, error: "x" }), false);
	const d = { ...data, events: [row, told, apex] };
	const html = eventsPage(d);
	assert.doesNotMatch(html, /2026122100/);
	assert.match(html, /<li><a href="\/2026122000">2026122000<\/a>, 1970-01-01 00:00 UTC: 2 delegations changed<\/li>/);
	assert.match(html, /<li><a href="\/2026121900">2026121900<\/a>, [^:]*:[^:]*: the root zone's own records changed<\/li>/);
	assert.match(eventsText(d), /^- https:\/\/rootchanges\.org\/2026122000\.txt, 1970-01-01 00:00 UTC: 2 delegations changed$/m);
	assert.match(eventsPage(data), /<p>None lately\.<\/p>/);
	/* Classified, events decide, and their sentences are listed. */
	assert.equal(notable({ ...told, events: 0, headline: "" }), false,
	    "TTLs alone");
	const zsk = { ...row, events: 1, headline: "a new ZSK", apex: 1 };
	assert.equal(notable(zsk), true);
	const said = { ...d, events: [zsk], said: new Map([[2026122100,
	    ["A new ZSK, key tag 1 (RSASHA256), was published in the root zone."]]]) };
	assert.match(eventsPage(said), /2026122100<\/a>, [^:]*:[^:]*: a new ZSK\n<ul>\n<li>A new ZSK, key tag 1 \(RSASHA256\), was published in the root zone\.<\/li>\n<\/ul>\n<\/li>/);
	assert.match(eventsText(said), /: a new ZSK\n  - A new ZSK, key tag 1/);
	assert.match(eventsPage(said), /<a href="https:\/\/www\.rfc-editor\.org\/rfc\/rfc9794">RFC 9794<\/a>/);
	assert.match(eventsText(said), /NIST SP 800-57 Part 1 \(https:\/\/csrc\.nist\.gov\/pubs\/sp\/800\/57\/pt1\/r5\/final\)/);
});

test("Today has the newest numbers; history has the charts", () => {
	const size = [{ day: 20000, serial: 2024101900,
	    kinds: { cc: 2, generic: 3, special: 1, test: 0 }, idn: 1, total: 6 }];
	const t = todayPage({ ...data, size });
	assert.match(t, /<p>2024101900 has 6 TLDs: 2 ccTLDs, 3 gTLDs and 1 special use; 1 is an IDN\.<\/p>/);
	assert.match(t, /<svg class="chart types"/);
	assert.doesNotMatch(t, /<svg class="chart size"/);
	assert.match(historyPage({ ...data, size }), /<svg class="chart size"/);
	assert.match(todayText({ ...data, size }), /## TLDs\n\n2024101900 has 6 TLDs/);
	assert.match(historyText({ ...data, size }), /Day by day, as text: https:\/\/rootchanges\.org\/size\.txt/);
});

test("The archive names a file it may not offer, without a link", () => {
	const held = { ...data, revisions: [{ ...data.revisions[0],
	    object: null }] };
	assert.ok(!/zone\.gz/.test(archivePage(held)));
	assert.ok(!/zone\.gz/.test(archiveText(held)));
	assert.match(archiveText(held), /\| not offered as received; only our own fetches are \|$/m);
});

test("Both pages say what confidence means", () => {
	for (const p of [page, text])
		assert.match(p, /Confidence runs from 1 to 5: 5 when a revision's ZONEMD and DNSSEC check; 4 when every signature checks, with no ZONEMD, and two or more independent copies agree; 3 when/);
});

test("The archive, coverage and sources reload each minute; the front page has nothing to reload", () => {
	const refresh = /<meta http-equiv="refresh" content="60">/;
	assert.match(page, refresh);
	assert.doesNotMatch(frontPage(data), refresh);
	assert.match(coveragePage(coverage([], 0)), refresh);
	assert.match(sourcesPage([]), refresh);
});

test("The history page links the tables' pages, not their text", () => {
	const h = historyPage(data);
	for (const p of ["/size", "/dnssec", "/keys"]) {
		assert.match(h, new RegExp(`<a href="${p}">`));
		assert.doesNotMatch(h, new RegExp(`<a href="${p}\\.txt">`));
	}
});

test("Each address reaches its theme's page, or its text", () => {
	assert.deepEqual(themeOf("/"), { which: "", text: false });
	assert.deepEqual(themeOf("/llms.txt"), { which: "", text: true });
	for (const t of ["archive", "today", "history", "events"] as const) {
		assert.deepEqual(themeOf(`/${t}`), { which: t, text: false });
		assert.deepEqual(themeOf(`/${t}.txt`), { which: t, text: true });
		assert.match(THEME_PAGES[t][0](data), /^<!DOCTYPE html>/);
		assert.match(THEME_PAGES[t][1](data), /^# /);
	}
	/* Every theme with a page can be reached, and as text. */
	for (const k of Object.keys(THEME_PAGES) as (keyof typeof THEME_PAGES)[]) {
		const path = k === "" ? "/" : `/${k}`;
		assert.deepEqual(themeOf(path), { which: k, text: false }, path);
		assert.deepEqual(themeOf(k === "" ? "/llms.txt" : `${path}.txt`),
		    { which: k, text: true }, path);
	}
	assert.equal(THEME_PAGES[""][0], frontPage);
	assert.equal(THEME_PAGES[""][1], textPage);
	assert.equal(THEME_PAGES.archive[0], archivePage);
	assert.equal(THEME_PAGES.history[1], historyText);
	for (const p of ["/llms", "/archive/", "/archivex", "/Archive",
	    "/coverage", "/index.txt", "//"])
		assert.equal(themeOf(p), null, p);
});

test("The type bar's names wrap rather than run off its edge", () => {
	const n = 1e20;
	const p = { day: 0, serial: 1, kinds: { cc: n, generic: n, special: n,
	    test: n }, idn: 0, total: 4 * n };
	const svg = typeBar(p);
	const xs = [...svg.matchAll(/<text x="([0-9.]+)"[^>]*>([^<]*)</g)]
	    .map((m) => Number(m[1]) + 7 * m[2].length);
	assert.ok(xs.every((x) => x <= 816), String(xs));
	const h = Number(/viewBox="0 0 816 ([0-9]+)"/.exec(svg)?.[1]);
	const ys = [...svg.matchAll(/<text x="[0-9.]+" y="([0-9]+)"/g)]
	    .map((m) => Number(m[1]));
	assert.ok(new Set(ys).size > 1, "more than one row");
	assert.ok(ys.every((y) => y < h));
});

test("The archive says what is being back-filled, and points at the sources", () => {
	const c = coverage([{ date: 20140305, n: 1 }], Date.UTC(2026, 11, 21, 12),
	    [{ source: "example/archive", zones: 7, first: 2014030500,
	    last: 2014030600 }]);
	const p = archivePage({ ...data, coverage: c });
	const at = p.indexOf("Being back-filled now: example/archive, 7 zones");
	assert.ok(at > 0 && at < p.indexOf('<svg class="strip"'));
	assert.match(archiveText({ ...data, coverage: c }),
	    /\n\nBeing back-filled now: example\/archive, 7 zones/);
	assert.doesNotMatch(archivePage(data), /Being back-filled/);
	assert.match(p, /<a href="\/sources">The sources<\/a> lists each/);
	assert.match(archiveText(data), /on what terms: https:\/\/rootchanges\.org\/sources\.txt/);
});

/* A month of results: DS digests failing, two days not held. */
const MONTH = windowDays(Date.UTC(2026, 11, 21, 12));
const COMPLIANCE = summarise({
	days: [
	    ...MONTH.slice(0, 27).map((day) => ({ day, check: "ds-digest",
	    verdict: "inconsistent", n: 2 })),
	    { day: 20261220, check: "serial", verdict: "consistent", n: 2 },
	    { day: 20261219, check: "serial", verdict: "not checked", n: 1 }],
	held: [...MONTH.slice(0, 27), 20261221].map((day) => ({ day, n: 2 })),
	newest: [{ serial: 2026122100, check: "ds-digest",
	    verdict: "inconsistent", detail: "SHA-1 (MUST NOT, RFC 9904 " +
	    "and RFC 9905): 2 TLDs, .a & .b" }],
	spans: [{ check: "ds-digest", first: 2019061100, last: 2026122100 }],
	progress: { checked: 1200, held: 17000, first: 2022010100,
	    last: 2026122100 },
}, MONTH);

test("The compliance page gives each check its reference and verdicts", () => {
	const d = { ...data, compliance: COMPLIANCE };
	const p = compliancePage(d, "x@example.org");
	assert.match(p, /<h3>DS digests<\/h3>\n<p>No TLD's DS records use a digest type/);
	assert.match(p, /<h3>KSK algorithms<\/h3>/);
	assert.match(p, /<h3>ZSK signatures<\/h3>/);
	/* Grouped by whose data each looks at (decision 0016). */
	const heads = [...p.matchAll(/<h2>([^<]*)<\/h2>/g)].map((m) => m[1]);
	assert.deepEqual(heads.slice(heads.indexOf("Since 1 Nov 2026") + 1,
	    heads.indexOf("Since 1 Nov 2026") + 5), ["The IANA functions operator",
	    "The Root Zone Maintainer", "The root server operators",
	    "TLD managers"]);
	assert.match(p, /<h2>TLD managers<\/h2>\n<p>Each TLD's manager chooses[^<]*not in how the root zone is run\.<\/p>\n<h3>DS algorithms<\/h3>/);
	assert.ok(p.indexOf("<h3>KSK algorithms</h3>") < p.indexOf(
	    "<h2>The Root Zone Maintainer</h2>"), "IANA's KSK first");
	assert.match(p, /<a href="https:\/\/www\.rfc-editor\.org\/rfc\/rfc8624#section-3\.3">RFC 8624, section 3\.3<\/a>/);
	assert.match(p, /Reference: observed practice: no published list[^<]*; <a href="https:\/\/www\.rfc-editor\.org\/rfc\/rfc9499#section-7">RFC 9499, section 7 \(glue, zone cut, delegation\)<\/a>; <a href="https:\/\/www\.rfc-editor\.org\/rfc\/rfc9471">RFC 9471<\/a>; <a href="[^"]*sac-048-en\.pdf">SSAC, SAC048, section 4\.2 \(orphan glue\)<\/a>; <a href="https:\/\/www\.iana\.org\/help\/nameserver-requirements">/);
	assert.match(p, /Newest, <a href="\/2026122100">2026122100<\/a>: inconsistent, SHA-1 .*\.a &amp; \.b\./);
	assert.match(p, /<h2>Since 1 Nov 2026<\/h2>/);
	assert.match(p, /Since 1 Nov 2026, 54 revisions checked: 54 inconsistent\. Inconsistent in revisions from <a href="\/2019061100">2019061100<\/a> to <a href="\/2026122100">2026122100<\/a>, not necessarily throughout; each revision's page says what was found\./);
	/* One revision is named once. */
	const one = complianceText({ ...data, compliance: { ...COMPLIANCE,
	    checks: COMPLIANCE.checks.map((c) => ({ ...c, first: c.last })) } });
	assert.match(one, /Inconsistent in 2026122100, whose page says what was found\./);
	assert.doesNotMatch(one, /from 2026122100 to 2026122100/);
	assert.match(p, /Nothing checked since 1 Nov 2026 yet\./);
	assert.match(p, /Checked so far: 1,200 of the 17,000 revisions held, from 2022010100 to 2026122100\./);
	assert.match(p, /<a href="\/compliance" title="Compliance" aria-current="page">/);
	assert.doesNotMatch(p, /<script/);
	/* The strip: 27 failing days, then two not held, then today waiting. */
	const strip = p.match(/<svg class="strip verdicts"[^]*?<\/svg>/)?.[0] ?? "";
	assert.equal(strip.match(/class="fail"/g)?.length, 27);
	/* Held days with no results: 28 for the other checks, today for DS
	 * digests. */
	assert.equal(strip.match(/class="wait"/g)?.length,
	    (CHECKS.length - 1) * 28 + 1);
	assert.match(strip, /<title>21 Dec 2026, serial: held, not checked yet \(2 revisions held\)<\/title>/);
	assert.match(strip, /<title>20 Dec 2026, serial: consistent<\/title>/);
	assert.match(strip, />Nov 2026<\/text>[^]*>Dec 2026<\/text>/);
	assert.equal(strip.match(/class="month"/g)?.length, 1, "a line before 1 December");
	const t = complianceText(d);
	assert.match(t, /^# Compliance\n/);
	assert.match(t, /\n  DS digests +✗{27} {3}\| {20}·\n/);
	assert.match(t, /\nThe Root Zone Maintainer\n  Serial +·{27} {3}\| {18}–✓·\n/);
	assert.match(t, /\n## TLD managers\n\nEach TLD's manager/);
	assert.match(t, /\n### DS digests\n/);
	assert.equal(strip.match(/class="party"/g)?.length, 4);
	assert.match(t, /Reference: RFC 8624, section 3\.3 \(https:\/\/www\.rfc-editor\.org\/rfc\/rfc8624#section-3\.3\); IANA, Digest Algorithms/);
	assert.match(t, /Newest, 2026122100: inconsistent, SHA-1/);
	assert.match(t, /\.a & \.b/);
	assert.match(complianceText(data), /Nothing checked yet\./);
});

