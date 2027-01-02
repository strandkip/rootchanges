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
 * The site's pages: the front page, which introduces the three themes
 * (decision 0012); each theme's page, the archive, the root zone today,
 * the root zone over time and events; and the pages under them. Plain HTML, no
 * JavaScript, each with the same as Markdown text, for robots.
 */

import { ICON_LINKS } from "./icons.ts";
import { type Coverage, coverageText, fillingText, isoDay, needText,
    runText, strip, STRIP_STYLE, yearBars, yearLabel, type YearNeed }
    from "./coverage.ts";
import { type SizePoint, sizeChart, sizeText, typeBar } from "./size.ts";
import { CHART_STYLE, esc } from "./chart.ts";
import { mixChart, mixName, mixRows, type SignPoint, seen, shareChart,
    shareText, signSentence, type Which } from "./signing.ts";
import { type KeyPoint, keyChart, keySentence, keySpans, keyText, kskLegend,
    firstOfLast, lastDays, ZSK_HISTORY_DAYS }
    from "./keys.ts";
import { type Line } from "./diff.ts";
import { and } from "./events.ts";
import { aboutText as noteAbout, type About, byDate, type Note, noteHtml, noteText } from "./notes.ts";
import { basisText } from "./confidence.ts";
import { CHECKS, PARTIES, type Party, type CheckSummary, type Compliance, type Day,
    type Reference, type Verdict } from "./compliance.ts";
import { densityText, heldText, type SourceStats } from "./sources.ts";
import { type History, type Server } from "./servers.ts";
import { type ChangeRow, headlineOf } from "./store.ts";
import { farText, SITE, thousands, title, when, where } from "./summary.ts";

export { SITE, when };

export interface PageRevision {
	serial: number;
	kind: string;
	source: string;
	fetchedAt: number;
	size: number;
	verified: boolean;
	checks: number;		/* 2 ZONEMD and DNSSEC, 1 DNSSEC alone, 0 none */
	confidence: number;	/* 1, the lowest, to 5 (decision 0014) */
	agreeing: number;	/* independent copies holding its records */
	content: string | null;	/* its canonical form's digest */
	detail: string;
	/* Its file, or null if its source's terms keep it from download. */
	object: string | null;
	quarantined: boolean;
}

/* In place of a file its source's terms keep from download. */
export const NOT_OFFERED = "not offered as received; only our own fetches are";

export interface PageData {
	revisions: PageRevision[];
	count: number;
	servers: { server: Server; h: History | undefined }[];
	problems: { at: number; text: string }[];
	changes: Map<number, ChangeRow>;
	coverage: Coverage;
	size: SizePoint[];
	signing: SignPoint[];
	keys: KeyPoint[];
	/* Our own fetches' changes, newest first, for events. */
	events: ChangeRow[];
	/* Their events' sentences, where the page shows them. */
	said: Map<number, string[]>;
	/* The notes on them, where the page shows them (decision 0015). */
	notes?: Map<number, Note[]>;
	/* The compliance theme's results, where the page shows them. */
	compliance: Compliance | null;
	now: number;
}

/* What a revision's page shows. */
export interface RevisionData {
	serial: number;
	copies: (PageRevision & { sha256: string })[];
	/* The content digest of the records served, or null: none are. */
	records: string | null;
	changes: ChangeRow | null;
	lines: Line[];
	said: string[];		/* its events' sentences */
	notes?: Note[];		/* and the notes on it (decision 0015) */
	older: number | null;
	newer: number | null;
	/* Its checks' results (decision 0013); none until it is checked. */
	checks?: { check: string; verdict: string; detail: string }[];
}

export const CSP = "default-src 'none'; style-src 'unsafe-inline'; " +
    "img-src 'self'; base-uri 'none'; form-action 'none'; " +
    "frame-ancestors 'none'";

export { esc };

function size(n: number): string {
	return n >= 1024 * 1024 ? `${(n / 1024 / 1024).toFixed(1)} MB` :
	    `${Math.round(n / 1024)} KB`;
}

/* The compliance verdicts' marks, for pages and pictures. */
export const VERDICT_STYLE = `svg.verdicts .ok { fill: var(--s6); }
svg.verdicts .fail { fill: var(--bad); }
svg.verdicts .cross { stroke: var(--bg); stroke-width: 2; fill: none; }
svg.verdicts .skip { fill: none; stroke: var(--dim); stroke-width: 1.5; }
svg.verdicts .wait { fill: var(--dim); }
svg.verdicts .month { stroke: var(--line); stroke-width: 1; }
svg.verdicts .party { font: 600 12px system-ui, sans-serif; fill: currentColor; }
p svg.verdicts { vertical-align: -2px; }
`;

const STYLE = `
:root { color-scheme: light dark; --fg: #1d1d1f; --bg: #fdfdfb;
  --dim: #6b6b70; --line: #ddd; --bad: #b3261e; --gap: #f4c7c3;
  --h1: #9ec5e8; --h2: #3d85c6; --h3: #1c4587;
  --s1: #257de0; --s2: #f47230; --s3: #00b894; --s4: #f2a600;
  --s5: #ee7fac; --s6: #008a17; --s7: #6a4ce2; --s8: #ec4647; }
@media (prefers-color-scheme: dark) { :root { --fg: #e8e8ea;
  --bg: #161618; --dim: #9a9aa0; --line: #333; --bad: #f2b8b5;
  --gap: #6e2a25; --h1: #2c4a66; --h2: #4f8fca; --h3: #a8cdf0;
  --s1: #338ced; --s2: #e76624; --s3: #00a888; --s4: #d28e05;
  --s5: #e24d8b; --s6: #0aac23; --s7: #9887ef; --s8: #eb6263; } }
body { font: 16px/1.5 system-ui, sans-serif; color: var(--fg);
  background: var(--bg); max-width: 60rem; margin: 2rem auto;
  padding: 0 1rem; }
h1 { font-size: 1.6rem; margin-bottom: 0.2rem; }
h2 { font-size: 1.15rem; margin-top: 2rem; }
h3 { font-size: 1rem; margin: 1rem 0 0.3rem; font-weight: 600; }
p.lede { color: var(--dim); margin-top: 0; }
table { border-collapse: collapse; width: 100%; font-size: 0.9rem; }
th, td { text-align: left; padding: 0.3rem 0.6rem 0.3rem 0;
  border-bottom: 1px solid var(--line); vertical-align: top; }
td.num { font-variant-numeric: tabular-nums; }
table.mix { width: auto; margin-bottom: 0.5rem; }
table.mix .num { text-align: right; padding-left: 1.2rem; }
.bad { color: var(--bad); }
.dim { color: var(--dim); }
summary { cursor: pointer; margin: 1rem 0 0.5rem; }
details.section > summary { margin: 1.2rem 0 0.5rem; }
details.section > summary h2 { display: inline; margin: 0; }
footer { margin-top: 3rem; font-size: 0.85rem; color: var(--dim); }
a { color: inherit; }
nav.gulls { display: flex; flex-wrap: wrap; gap: 0.5rem;
  margin-bottom: 1rem; }
nav.gulls a { display: block; line-height: 0; border-radius: 10px;
  border: 1px solid var(--line); background: #fff; overflow: hidden; }
nav.gulls a:hover { border-color: var(--dim); }
nav.gulls a[aria-current="page"] { border: 2px solid #E8593C;
  margin: -1px; }
nav.gulls img { width: 56px; height: 56px; }
@media (max-width: 30rem) { nav.gulls { gap: 0.4rem; }
  nav.gulls img { width: 46px; height: 46px; } }
section.note { border-left: 3px solid var(--line); padding-left: 0.8rem;
  margin: 0.8rem 0; }
${STRIP_STYLE}${CHART_STYLE}
${VERDICT_STYLE}`;

/* Where to write about problems or suggestions; left out if empty. */
const CONTACT = "jabley@strandkip.nl";
const REPO = "https://github.com/strandkip/rootchanges";
const CC_BY = "https://creativecommons.org/licenses/by/4.0/";

/*
 * Who makes the root zone, and that this site is neither of them (Joe, 23
 * December 2026). The root zone is published by the Root Zone Maintainer,
 * so "published by IANA" was wrong.
 */
const PRODUCTION = "Root zone production is a shared responsibility of " +
    "the IANA Functions Operator and the Root Zone Maintainer. The Root " +
    "Zone Museum is an independent plaything and is not affiliated with " +
    "or operated by either of those organisations.";

/*
 * The terms for what the site makes of the root zone: its analysis and
 * visualisations, under CC BY 4.0, crediting Joe Abley with a link here; not
 * the root zone or the archived files (Joe, 20 December 2026; shortened,
 * 23 December 2026).
 */
const TERMS = "Analysis and visualisations © Joe Abley, under the Creative " +
    "Commons Attribution 4.0 licence (CC BY 4.0): anyone may share and " +
    "adapt them, for any purpose, crediting Joe Abley with a link to " +
    `${SITE}/. The root zone and the archived files are not covered; ` +
    "each source's own terms apply. Where there is no copyright, none " +
    "is claimed.";
const TERMS_LINE = `${TERMS} The licence: ${CC_BY}`;
const ZONE_URL = "https://www.internic.net/domain/root.zone";

const EF = "E and F are not expected to answer: their addresses are " +
    "on Cloudflare's edge, where a Cloudflare Worker such as this cannot " +
    "reach them, because Cloudflare provides additional infrastructure " +
    "that supports them. E is run by NASA, F by ISC.";

/* What changed in a revision, briefly: its title without the serial. */
export function changedText(c: ChangeRow | null | undefined): string {
	if (c === null || c === undefined)
		return "not worked out yet";
	if (c.error !== null)
		return "could not be worked out";
	return title(headlineOf(c)).replace(/^[^:]*: /, "");
}

function checked(r: PageRevision): string {
	return basisText(r.checks, r.agreeing, r.quarantined);
}

/* How far it can be trusted, from 1 to 5, and why (decision 0014). */
function graded(r: PageRevision): string {
	return r.quarantined ? checked(r) :
	    `${r.confidence} (${checked(r)})`;
}

/*
 * A copy's content digest, short: copies of a serial with the same one
 * hold the same records (decision 0006).
 */
function contentText(r: PageRevision): string {
	return r.content === null ? "not worked out yet" :
	    r.content === "" ? "unreadable" : r.content.slice(0, 12);
}

/* A server's last answer, or null if it has never been asked. */
function serverState(h: History | undefined):
    { ok: boolean, at: number, error: string } | null {
	const ok = h?.lastOk, fail = h?.lastFail;
	if (ok === undefined && fail === undefined)
		return null;
	if (fail === undefined || (ok !== undefined && ok > fail))
		return { ok: true, at: ok as number, error: "" };
	return { ok: false, at: fail, error: h?.lastError ?? "" };
}

/* One line of a Markdown table: no pipes or line breaks in a cell. */
function mdRow(cells: string[]): string {
	return "| " + cells.map((c) => c.replace(/[|\r\n]/g, " "))
	    .join(" | ") + " |";
}

const MIX_HEAD = (which: Which) => [which === "algorithms" ? "Algorithm" :
    "Digest type", "Number", "TLDs with a DS", "Share"];

/* The newest revision's mix as a Markdown table and a blank line. */
function mixMarkdown(points: SignPoint[], which: Which): string[] {
	const p = points[points.length - 1];
	if (p === undefined)
		return [];
	const rows = mixRows(p, which);
	return [mdRow(MIX_HEAD(which)), mdRow(["---", "---", "---", "---"]),
	    ...(rows.length === 0 ? [mdRow(["none", "", "", ""])] :
	    rows.map((r) => mdRow([r.name, String(r.number), String(r.tlds),
	    r.share]))), ""];
}

/* And as HTML. */
function mixTable(points: SignPoint[], which: Which): string {
	const p = points[points.length - 1];
	if (p === undefined)
		return "";
	const rows = mixRows(p, which);
	return `<table class="mix">\n<tr>${MIX_HEAD(which).map((h, i) =>
	    `<th${i > 0 ? ' class="num"' : ""}>${h}</th>`).join("")}</tr>\n` +
	    (rows.length === 0 ? "<tr><td>None</td><td></td><td></td><td></td>" +
	    "</tr>\n" : rows.map((r) => `<tr><td>${esc(r.name)}</td>` +
	    `<td class="num">${r.number}</td><td class="num">` +
	    `${thousands(r.tlds)}</td><td class="num">${r.share}</td></tr>\n`)
	    .join("")) + "</table>";
}

/*
 * The pages that change as the archive grows reload themselves each
 * minute, as often as the cron can change them, with no script.
 */
const REFRESH = '<meta http-equiv="refresh" content="60">';

/* What the confidence column means. */
const CONFIDENCE = "Confidence runs from 1 to 5: 5 when a revision's " +
    "ZONEMD and DNSSEC check; 4 when every signature checks, with no " +
    "ZONEMD, and two or more independent copies agree; 3 when every " +
    "signature checks in one copy, or when three or more independent " +
    "copies agree with nothing to check, such as any from before the " +
    "root zone was signed in 2010; 2 when two such copies agree; and 1 " +
    "for one copy with nothing to check, or one that failed its checks. " +
    "Signatures do not cover delegations and glue, most of the root " +
    "zone, so copies that agree are what vouch for those. Copies are " +
    "independent when they are in different collections, or in one but " +
    "taken from different places, such as two root servers.";

/*
 * The site's three themes (decision 0012), each with a page and a text
 * twin. The front page and llms.txt introduce them in the same words.
 */
interface Theme {
	path: string;
	name: string;
	about: string;
}

const ARCHIVE: Theme = { path: "/archive", name: "The archive",
    about: "Every revision of the root zone held, as received, from our " +
    "own fetches and from archives others have kept; how each was " +
    "checked, and how far it can be trusted; which days are held, and " +
    "where the gaps are." };
const TODAY: Theme = { path: "/today", name: "The root zone today",
    about: "What the root zone looks like in its newest revision: its " +
    "TLDs by type, how many have a DS and of which algorithms, and the " +
    "root zone's own keys." };
const HISTORY: Theme = { path: "/history", name: "The root zone over time",
    about: "How the root zone has changed: its size, DNSSEC among its " +
    "TLDs, and its own KSKs, day by day." };
const EVENTS: Theme = { path: "/events", name: "Events",
    about: "Changes worth telling people about: TLDs added and removed, " +
    "delegations changed, keys rolled. A revision whose only changes are " +
    "the serial and signatures is not an event." };
const COMPLIANCE: Theme = { path: "/compliance", name: "Compliance",
    about: "Each revision checked against what governs the root zone, " +
    "every check citing its reference: an RFC, an IANA registry, or, " +
    "where nothing is written, observed practice, saying so." };
const THEMES = [ARCHIVE, TODAY, HISTORY, EVENTS, COMPLIANCE];

/* Which revisions the events come from (decision 0012). */
/* What the words about keys mean, and whose they are. */
const RFC9794 = "https://www.rfc-editor.org/rfc/rfc9794";
const SP800_57 = "https://csrc.nist.gov/pubs/sp/800/57/pt1/r5/final";
const KEYS_HTML = `A key named by its tag is described by its algorithm,
an RSA key's modulus, the symmetric key it is comparable to, from table
2 of <a href="${SP800_57}">NIST SP 800-57 Part 1</a>, and whether its
algorithm is traditional or post-quantum, as
<a href="${RFC9794}">RFC 9794</a> has those words: a traditional
algorithm is one that a large enough quantum computer would break.`;
const KEYS_TEXT = "A key named by its tag is described by its " +
    "algorithm, an RSA key's modulus, the symmetric key it is comparable " +
    `to, from table 2 of NIST SP 800-57 Part 1 (${SP800_57}), and ` +
    "whether its algorithm is traditional or post-quantum, as RFC 9794 " +
    `(${RFC9794}) has those words: a traditional algorithm is one that a ` +
    "large enough quantum computer would break.";

const EVENTS_FROM = "What happened in each revision we fetched " +
    "ourselves, newest first. Revisions back-filled from archives are " +
    "history, not news, and are left out.";


/*
 * A revision whose changes are worth telling: one with events, or, not
 * yet classified, one whose changes go beyond the serial and signatures.
 */
export function notable(c: ChangeRow): boolean {
	return c.error === null && c.previous !== null && (c.events === null ?
	    c.changed > 0 || c.apex === 1 : c.events > 0);
}

/* The links along the top of every page; here is the theme it is in. */
function nav(here: Theme): string {
	const gull = (path: string, src: string, name: string, current:
	    boolean) => `<a href="${path}" title="${esc(name)}"` +
	    `${current ? ' aria-current="page"' : ""}><img src="${src}" ` +
	    `width="56" height="56" alt="${esc(name)}"></a>`;
	return `<nav class="gulls">${gull("/", "/favicon.svg",
	    "rootchanges", false)}\n` + THEMES.map((t) => gull(t.path,
	    `/art/${t.path.slice(1)}.svg`, t.name, t === here)).join("\n") +
	    "</nav>";
}

/*
 * Which page an address is: "" for the front page, or a theme's name,
 * and whether it is the text twin; null for any other address.
 * /llms.txt is the front page's text.
 */
const THEME =
    /^\/(?:(archive|today|history|events|compliance)(\.txt)?|(llms)\.txt)?$/;

export function themeOf(path: string):
    { which: keyof typeof THEME_PAGES; text: boolean } | null {
	const m = THEME.exec(path);
	if (m === null)
		return null;
	return { which: (m[1] ?? "") as keyof typeof THEME_PAGES,
	    text: m[2] !== undefined || m[3] !== undefined };
}

/* The page and its text for each. */
export const THEME_PAGES = {
	"": [frontPage, textPage],
	archive: [archivePage, archiveText],
	today: [todayPage, todayText],
	history: [historyPage, historyText],
	events: [eventsPage, eventsText],
	compliance: [compliancePage, complianceText],
} as const;

function htmlHead(name: string, text: string, refresh: boolean,
    style = ""): string {
	return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
${refresh ? `${REFRESH}\n` : ""}<title>${esc(name)}</title>
<link rel="alternate" type="text/plain" href="${esc(text)}">
<link rel="alternate" type="application/atom+xml" href="/feed" title="Root zone changes">
${ICON_LINKS}
<style>${STYLE}${style}</style>
</head>
<body>`;
}

function themePage(t: Theme, body: string, contact: string,
    refresh = true): string {
	return `${htmlHead(`${t.name} - rootchanges`, `${t.path}.txt`, refresh)}
${nav(t)}
<h1>${esc(t.name)}</h1>
<p class="lede">${esc(t.about)}</p>
${body}
${footer(contact, `${t.path}.txt`)}
</body>
</html>
`;
}

function aboutText(contact: string): string[] {
	return ["## About", "",
	    `${PRODUCTION} Source and design: ${REPO}. Problems or ` +
	    `suggestions: ` + (contact === "" ? `${REPO}/issues.` :
	    `${contact}.`), "",
	    TERMS_LINE, ""];
}

function countText(n: number): string {
	return `${thousands(n)} revision${n === 1 ? "" : "s"} so far.`;
}

/* The front page as Markdown text, for /llms.txt: the themes. */
export function textPage(d: PageData, contact = CONTACT): string {
	return ["# rootchanges", "",
	    "> Every revision of the DNS root zone, kept as it was published, " +
	    "and what changed in each.", "",
	    `The same as HTML, for people: ${SITE}/`, "",
	    "The site has five themes: the archive; visualisations of the " +
	    "root zone, today and over time; events; and compliance. Each " +
	    "has a page, given here as text.", "",
	    ...THEMES.flatMap((t) => [`## ${t.name}`, "", t.about, "",
	    `${SITE}${t.path}.txt`, ""]),
	    "## Other addresses", "",
	    `- ${SITE}/SERIAL.txt: what changed in one revision, and ` +
	    `${SITE}/SERIAL.diff for every record added or removed.`,
	    `- ${SITE}/feed: an Atom feed of each new revision with events, ` +
	    `as it is fetched, and ${SITE}/tld/NAME/feed for one TLD's ` +
	    "changes; revisions back-filled from archives are not in them.",
	    `- ${SITE}/notes.txt: what people have written about events, ` +
	    "with links; each note is also given with what it is about.",
	    `- ${SITE}/sources.txt and ${SITE}/coverage.txt: where the ` +
	    "revisions come from, and which days are held.",
	    `- ${SITE}/size.txt, ${SITE}/dnssec.txt and ${SITE}/keys.txt: ` +
	    "the numbers behind the visualisations, day by day.", "",
	    ...aboutText(contact)].join("\n");
}

/*
 * The servers, most recently asked first, whether they answered or
 * not; those never asked last, in the list's own order.
 */
export function byRecent(servers: PageData["servers"]):
    PageData["servers"] {
	const at = (h: History | undefined) =>
	    Math.max(h?.lastOk ?? -1, h?.lastFail ?? -1);
	return servers.slice().sort((a, b) => at(b.h) - at(a.h));
}

/* A notable revision, in a list, with what happened in it if known. */
function eventItem(c: ChangeRow, said: string[] = [],
    notes: Note[] = []): string {
	return `<li><a href="/${c.serial}">${c.serial}</a>, ` +
	    `${when(c.fetched_at)}: ${esc(changedText(c))}` +
	    (said.length === 0 ? "" : `\n<ul>\n${said.map((s) =>
	    `<li>${esc(s)}</li>`).join("\n")}\n</ul>\n`) +
	    notes.map((n) => `\n${noteHtml(n, 3)}\n`).join("") + "</li>";
}

/* Notes as text, indented under what they are about. */
function notesIndented(notes: Note[], indent: string): string[] {
	return notes.flatMap((n) => noteText(n, SITE).map((l) =>
	    l === "" ? indent.trimEnd() : `${indent}${l}`));
}

/*
 * Each theme's word and gull on the front page (Joe, 23 December 2026:
 * "A gull and a nice prominent link word or phrase would be fine";
 * the details are a click away).
 */
const FRONT: [Theme, string, string][] = [
	[ARCHIVE, "Archive", "archive"],
	[TODAY, "Today", "today"],
	[HISTORY, "History", "history"],
	[EVENTS, "Events", "events"],
	[COMPLIANCE, "Compliance", "compliance"],
];

const FRONT_STYLE = `
h1.seal { text-align: center; margin: 1rem 0 1.5rem; }
p.years { margin: 0 auto 1.5rem; max-width: 776px; }
p.years a { display: block; }
h1.seal img { width: min(300px, 80vw); height: auto; }
ul.gulls { list-style: none; padding: 0; margin: 0 auto;
  display: grid; grid-template-columns: repeat(5, minmax(0, 1fr));
  gap: clamp(0.4rem, 2vw, 1rem); max-width: 30rem; }
ul.gulls a { display: block; text-align: center; text-decoration: none;
  font-weight: 600; font-size: clamp(0.6rem, 2.6vw, 0.95rem);
  white-space: nowrap; }
ul.gulls img { display: block; width: 100%; height: auto;
  margin-bottom: 0.3rem; background: #fff; border: 1px solid var(--line);
  border-radius: 10px; }
ul.gulls a:hover span { text-decoration: underline; }
`;

/*
 * The front page: the seal; the share of each year's days held, with
 * no words, linking to the archive; and a gull for each theme, linking
 * to it,
 * with no menu above them, since the gulls are the menu (Joe, 23
 * December 2026). It changes only with the code, so it does
 * not reload itself as the theme pages do.
 */
export function frontPage(d: PageData, contact = CONTACT): string {
	return `${htmlHead("rootchanges", "/llms.txt", false, FRONT_STYLE)}
<h1 class="seal"><img src="/art/museum.svg" width="300" height="300"
alt="Root Zone Museum"></h1>
${d.coverage.first === null ? "" : `<p class="years"><a href="/archive"
title="The archive">${yearBars(d.coverage)}</a></p>
`}
<ul class="gulls">
${FRONT.map(([t, word, art]) => `<li><a href="${t.path}" title="${esc(t.name)}">` +
	    `<img src="/art/${art}.svg" width="140" height="140" alt="">` +
	    `<span>${esc(word)}</span></a></li>`).join("\n")}
</ul>

${footer(contact, "/llms.txt")}
</body>
</html>
`;
}

/* The servers' table, as HTML. */
function serversHtml(d: PageData): string {
	const row = ({ server: s, h }: PageData["servers"][number]) => {
		const st = serverState(h);
		const state = st === null ?
		    '<span class="dim">not yet asked</span>' : st.ok ?
		    `answered ${when(st.at)}` :
		    `<span class="bad">failed ${when(st.at)}</span>: ` +
		    esc(st.error);
		return `<tr><td>${esc(s.name)}</td><td>${esc(s.address)}</td>` +
		    `<td class="num">${h?.lastSerial ?? ""}</td><td>${state}</td></tr>`;
	};
	return `<table>
<tr><th>Name</th><th>Address</th><th>Last serial</th><th>Last asked</th></tr>
${byRecent(d.servers).map(row).join("\n")}
</table>`;
}

const METHOD = "Every fifteen minutes this asks root servers and ICANN's " +
    "transfer servers for the root zone's serial. When a new one appears " +
    "it fetches the zone, from the file IANA publishes or by zone " +
    "transfer, checks its ZONEMD and the DNSSEC signatures over it, " +
    "keeps it, byte for byte, for good, and works out what changed since " +
    "the revision before. Older revisions come from archives others have " +
    "kept.";

const FILES = "Each file is gzipped. A zone file is as IANA served it; " +
    "an AXFR is the DNS messages as the server sent them, each after its " +
    "two-octet length, as on the wire.";

export function archivePage(d: PageData, contact = CONTACT): string {
	const revs = d.revisions.map((r) => `<tr>
<td class="num"><a href="/${r.serial}">${r.serial}</a></td>
<td>${when(r.fetchedAt)}</td>
<td>${r.quarantined ? `<span class="bad">${checked(r)}</span>` :
	    r.checks > 0 ? graded(r) : `<span class="dim">${graded(r)}</span>`}</td>
<td>${r.quarantined ? "" : esc(changedText(d.changes.get(r.serial)))}</td>
<td>${esc(r.source)}</td>
<td class="num">${r.object === null ? size(r.size) :
	    `<a href="/${esc(r.object)}">${size(r.size)}</a>`}</td>
</tr>`).join("\n");
	const problems = d.problems.length === 0 ? "<p>None.</p>" :
	    "<table>\n" + d.problems.map((p) =>
	    `<tr><td>${when(p.at)}</td><td>${esc(p.text)}</td></tr>`)
	    .join("\n") + "\n</table>";
	return themePage(ARCHIVE, `<p>${countText(d.count)}
${esc(METHOD).replace("the file IANA publishes",
	    `<a href="${esc(ZONE_URL)}">the file IANA publishes</a>`)}</p>
<p>${CONFIDENCE}</p>

<h2>Coverage</h2>
<p>${esc(coverageText(d.coverage))}</p>
${d.coverage.filling.length > 0 ?
	    `<p>${esc(fillingText(d.coverage))}</p>\n` : ""}${strip(d.coverage)}
<p><a href="/coverage">Coverage in detail</a>: every gap, and the
years where another source would help most.</p>

<h2>Sources</h2>
<p>The revisions come from our own fetches and from archives others
have kept. <a href="/sources">The sources</a> lists each, with thanks
to those who kept it, how much it holds, and on what terms.</p>

<details class="section">
<summary><h2>Newest revisions</h2></summary>
${d.revisions.length === 0 ? "<p>None yet.</p>" : `<table>
<tr><th>Serial</th><th>Fetched</th><th>Confidence</th><th>Changes</th><th>From</th><th>File</th></tr>
${revs}
</table>`}
<p class="dim">Each serial links to what changed in it, and each size
to its file. ${FILES}</p>
</details>

<details class="section">
<summary><h2>Servers</h2></summary>
<p>Every address asked, most recently asked first.</p>
${serversHtml(d)}
<p class="dim">${EF}</p>
</details>

<details class="section">
<summary><h2>Recent problems</h2></summary>
${problems}
</details>`, contact);
}

export function archiveText(d: PageData, contact = CONTACT): string {
	const l: string[] = [`# ${ARCHIVE.name}`, "", ARCHIVE.about, "",
	    `${countText(d.count)} ${METHOD.replace("the file IANA publishes",
	    `the file IANA publishes (${ZONE_URL})`)}`, "", CONFIDENCE, "",
	    `The same as HTML: ${SITE}${ARCHIVE.path}`, "",
	    "## Coverage", "", coverageText(d.coverage), "",
	    ...(d.coverage.filling.length > 0 ?
	    [fillingText(d.coverage), ""] : []),
	    `Coverage in detail, as text: every gap, and the years where ` +
	    `another source would help most: ${SITE}/coverage.txt`, "",
	    "## Sources", "", "The revisions come from our own fetches and " +
	    "from archives others have kept. Each, with thanks to those who " +
	    `kept it, how much it holds, and on what terms: ${SITE}/sources.txt`,
	    "", "## Newest revisions", ""];
	if (d.revisions.length === 0)
		l.push("None yet.", "");
	else {
		l.push(mdRow(["Serial", "Fetched", "Confidence", "Changes", "From",
		    "Octets", "Page", "File"]),
		    mdRow(["---", "---", "---", "---", "---", "---", "---", "---"]));
		for (const r of d.revisions)
			l.push(mdRow([String(r.serial), when(r.fetchedAt),
			    graded(r), r.quarantined ? "" :
			    changedText(d.changes.get(r.serial)), r.source,
			    String(r.size), `${SITE}/${r.serial}.txt`,
			    r.object === null ? NOT_OFFERED : `${SITE}/${r.object}`]));
		l.push("");
	}
	l.push(`${FILES} Octets are counted before gzip.`, "", "## Servers", "",
	    mdRow(["Name", "Address", "Last serial", "Last asked"]),
	    mdRow(["---", "---", "---", "---"]));
	for (const { server: s, h } of byRecent(d.servers)) {
		const st = serverState(h);
		l.push(mdRow([s.name, s.address, String(h?.lastSerial ?? ""),
		    st === null ? "not yet asked" : st.ok ?
		    `answered ${when(st.at)}` :
		    `failed ${when(st.at)}: ${st.error}`]));
	}
	l.push("", EF, "", "## Recent problems", "");
	if (d.problems.length === 0)
		l.push("None.");
	else
		for (const p of d.problems)
			l.push(`- ${when(p.at)}: ${p.text.replace(/[\r\n]/g, " ")}`);
	l.push("", ...aboutText(contact));
	return l.join("\n");
}

export function todayPage(d: PageData, contact = CONTACT): string {
	const p = d.size[d.size.length - 1];
	return themePage(TODAY, `<h2>TLDs</h2>
<p>${esc(sizeSentence(d.size))}</p>
${typeBar(p)}
<p class="dim">By the types in IANA's root zone database: country code,
generic, special use (arpa) and test. IDNs, whose names start xn--,
are of any type. <a href="/history">Over time</a>.</p>

<h2>DNSSEC</h2>
<p>${esc(signSentence(d.signing))}</p>
<h3>Algorithms</h3>
${mixTable(d.signing, "algorithms")}
<h3>Digest types</h3>
${mixTable(d.signing, "digests")}
<p class="dim">A TLD with DS records of two algorithms or digest types,
as while it rolls from one to another, counts under both, so the shares
can add up to more than 100%.</p>

<h2>The root zone's keys</h2>
<p>${esc(keySentence(d.keys))}</p>
${kskLegend(d.keys) === "" ? "" : `<p class="dim">${esc(kskLegend(d.keys))}
<a href="/keys">Every key</a>.</p>`}`, contact);
}

export function todayText(d: PageData, contact = CONTACT): string {
	return [`# ${TODAY.name}`, "", TODAY.about, "",
	    `The same as HTML: ${SITE}${TODAY.path}`, "",
	    "## TLDs", "", sizeSentence(d.size), "",
	    "## DNSSEC", "", signSentence(d.signing), "",
	    ...mixMarkdown(d.signing, "algorithms"),
	    ...mixMarkdown(d.signing, "digests"),
	    "## The root zone's keys", "", keySentence(d.keys), "",
	    ...(kskLegend(d.keys) === "" ? [] : [kskLegend(d.keys), ""]),
	    ...aboutText(contact)].join("\n");
}

export function historyPage(d: PageData, contact = CONTACT): string {
	return themePage(HISTORY, `<h2>Size of the root zone</h2>
<p>${esc(sizeSentence(d.size))} <a href="/size">Day by day</a>.</p>
${sizeChart(d.size)}
<p class="dim">By the types in IANA's root zone database: country code,
generic, special use (arpa) and test. Hover over the chart for a day's
numbers.</p>

<h2>DNSSEC</h2>
<p>${esc(signSentence(d.signing))} <a href="/dnssec">Day by
day</a>.</p>
${shareChart(d.signing)}
<p class="dim">Above, the share of TLDs with a DS. Below, how many have
a DS of each algorithm, then of each digest type; a TLD rolling from
one to another counts under both. The charts start on the first day the
root was signed or had a DS; days with neither are gaps.</p>
<h3>Algorithms</h3>
${mixChart(d.signing, "algorithms")}
<h3>Digest types</h3>
${mixChart(d.signing, "digests")}

<h2>The root zone's keys</h2>
<p>${esc(keySentence(d.keys))} <a href="/keys">Every key</a>.</p>
${keyChart(d.keys)}
<p class="dim">A row for each KSK at the apex, in the order they
appeared: solid while the key signs, pale while it is published but
signs nothing, outlined once revoked. Each bar runs from the first
revision held with the key doing that to the next revision held.
${esc(kskLegend(d.keys))} Hover over a bar for its dates.</p>
<h3>ZSKs over the last year</h3>
${keyChart(lastDays(d.keys, ZSK_HISTORY_DAYS), false,
    firstOfLast(d.keys, ZSK_HISTORY_DAYS), d.keys)}
<p class="dim">The same for the ZSKs, over the last year only: rolled
every quarter, the root zone has had dozens since 2010, too many to draw
in one chart. The <a href="/keys">table</a> has every key.</p>`, contact);
}

export function historyText(d: PageData, contact = CONTACT): string {
	return [`# ${HISTORY.name}`, "", HISTORY.about, "",
	    `The same as HTML, with charts: ${SITE}${HISTORY.path}`, "",
	    "## Size of the root zone", "", sizeSentence(d.size), "",
	    `Day by day, as text: ${SITE}/size.txt`, "",
	    "## DNSSEC", "", signSentence(d.signing), "",
	    `Day by day, as text: ${SITE}/dnssec.txt`, "",
	    "## The root zone's keys", "", keySentence(d.keys), "",
	    ...(kskLegend(d.keys) === "" ? [] : [kskLegend(d.keys), ""]),
	    "The HTML page also draws the ZSKs over the last year; rolled " +
	    "every quarter, there have been too many since 2010 to draw in one " +
	    "chart.", "",
	    `Every key, as text: ${SITE}/keys.txt`, "",
	    ...aboutText(contact)].join("\n");
}

export function eventsPage(d: PageData, contact = CONTACT): string {
	const events = d.events.filter(notable);
	return themePage(EVENTS, `<p>${esc(EVENTS_FROM)}</p>
${events.length === 0 ? "<p>None lately.</p>" :
	    `<ul>\n${events.map((c) => eventItem(c, d.said.get(c.serial),
	    d.notes?.get(c.serial)))
	    .join("\n")}\n</ul>`}
<p class="dim">${KEYS_HTML}</p>
<p>Follow along with the <a href="/feed">Atom feed</a>, or one TLD's at
<code>/tld/NAME/feed</code>. <a href="/notes">The notes</a> are what
people have written about events, all together.</p>`, contact);
}

export function eventsText(d: PageData, contact = CONTACT): string {
	const events = d.events.filter(notable);
	return [`# ${EVENTS.name}`, "", EVENTS.about, "", EVENTS_FROM, "",
	    ...(events.length === 0 ? ["None lately."] : events.flatMap((c) =>
	    [`- ${SITE}/${c.serial}.txt, ${when(c.fetched_at)}: ` +
	    changedText(c), ...(d.said.get(c.serial) ?? []).map((s) =>
	    `  - ${s}`), ...notesIndented(d.notes?.get(c.serial) ?? [],
	    "  > ")])), "", KEYS_TEXT, "",
	    `Atom feeds: ${SITE}/feed, and ${SITE}/tld/NAME/feed for one ` +
	    `TLD's changes. What people have written about events: ` +
	    `${SITE}/notes.txt`, "", ...aboutText(contact)].join("\n");
}

/* TERMS, with the licence's name a link to it. */
function termsHtml(): string {
	const [before, after] = TERMS.split("CC BY 4.0");
	return `${esc(before)}<a href="${CC_BY}" rel="license">CC BY 4.0</a>` +
	    esc(after);
}

function footer(contact: string, text: string): string {
	return `<footer>
<p>${esc(PRODUCTION)} Source and design <a href="${REPO}">here</a>. Problems or
suggestions: ${contact === "" ? `<a href="${REPO}/issues">an issue</a>` :
	    `<a href="mailto:${esc(contact)}">${esc(contact)}</a>`}.
For robots, the same as text: <a href="${esc(text)}">${esc(text.slice(1))}</a>.</p>
<p>${termsHtml()}</p>
</footer>`;
}

/* The counts kept out of the summary, in a sentence. */
function churn(c: ChangeRow): string {
	const all = `In all, ${thousands(c.added)} record` +
	    `${c.added === 1 ? " was" : "s were"} added and ` +
	    `${thousands(c.removed)} removed`;
	const kinds = ([[c.rrsig_added, c.rrsig_removed, "signatures (RRSIG)"],
	    [c.nsec_added, c.nsec_removed, "NSEC records"]] as
	    [number, number, string][]).filter(([a, r]) => a + r > 0)
	    .map(([a, r, what]) => `${thousands(a)} added and ` +
	    `${thousands(r)} removed were ${what}`);
	return kinds.length === 0 ? `${all}.` :
	    `${all}; of those, ${kinds.join(", and ")}.`;
}

/* What a revision's page says about its changes, as text. */
function changesProse(d: RevisionData): string {
	const c = d.changes;
	if (c === null)
		return d.copies.some((r) => !r.quarantined) ?
		    "What changed has not been worked out yet. Revisions are " +
		    "worked out newest first, as many a minute as time allows " +
		    "beside filing, so while older ones are being filed from " +
		    "an archive this one may wait hours." :
		    "Every copy of this revision failed its checks, so " +
		    "nothing is worked out from it.";
	if (c.error !== null)
		return `What changed could not be worked out: ${c.error}`;
	if (c.previous === null && typeof c.nearest === "number")
		return `${cap(farText(c.nearest))}. It has ${thousands(c.tlds)} TLDs.`;
	if (c.previous === null)
		return "The first revision in the archive, with " +
		    `${thousands(c.tlds)} TLDs: nothing to compare it with.`;
	if (d.lines.length === 0)
		return `Nothing but ${c.rrsig_added + c.rrsig_removed > 0 ?
		    "the serial and signatures" : "the serial"} changed since ${c.previous}. ` +
		    churn(c);
	return "";
}

/*
 * A revision's check results, by whose data each looks at, in PARTIES'
 * order, then in CHECKS' order; a result for a check no longer listed
 * is left out.
 */
function checkRows(d: RevisionData):
    { name: string; whose: string; verdict: string; detail: string }[] {
	const got = d.checks ?? [];
	return PARTIES.flatMap((p) => CHECKS.filter((c) => c.party === p.id))
	    .flatMap((c) => got.filter((r) => r.check === c.id)
	    .map((r) => ({ name: cap(c.name), whose: cap(partyOf(c.party).short),
	    verdict: r.verdict, detail: r.detail })));
}

const CHECKS_LEDE = "Each check is held to the references in force on " +
    "the revision's own date; Compliance has each check, its reference, " +
    "and how the root zone has fared lately.";

function checksHtml(d: RevisionData): string {
	const rows = checkRows(d);
	return `<h2>Checks</h2>
<p>${rows.length === 0 ? "Not checked yet." :
	    esc(CHECKS_LEDE).replace("Compliance",
	    '<a href="/compliance">Compliance</a>')}</p>${rows.length === 0 ? "" :
	    `\n<table>
<tr><th>Check</th><th>Whose data</th><th>Verdict</th><th>What was found</th></tr>
${rows.map((r) => `<tr><td>${esc(r.name)}</td><td>${esc(r.whose)}</td><td>${r.verdict ===
	    "inconsistent" ? `<span class="bad">${esc(r.verdict)}</span>` :
	    esc(r.verdict)}</td><td>${esc(r.detail)}</td></tr>`).join("\n")}
</table>`}`;
}

function checksText(d: RevisionData): string[] {
	const rows = checkRows(d);
	return rows.length === 0 ? ["Checks: not checked yet."] :
	    [`Checks, as at ${SITE}/compliance: ${CHECKS_LEDE}`, "",
	    ...rows.map((r) => `  ${r.name} (${r.whose}): ${r.verdict}` +
	    (r.detail === "" ? "" : `; ${r.detail}`))];
}

export function revisionPage(d: RevisionData, contact = CONTACT): string {
	const c = d.changes;
	const near = [d.older === null ? "" :
	    `<a href="/${d.older}">&larr; ${d.older}</a>`,
	    d.newer === null ? "" : `<a href="/${d.newer}">${d.newer} &rarr;</a>`]
	    .filter((x) => x !== "").join(" &middot; ");
	const prose = changesProse(d);
	const lines = d.lines.length === 0 ? "" : `<table>
<tr><th>Where</th><th>What changed</th></tr>
${d.lines.map((l) => `<tr><td>${esc(where(l.tld))}</td><td>${esc(l.text)}</td></tr>`).join("\n")}
</table>
<p class="dim">${esc(c === null ? "" : churn(c))}</p>`;
	const full = c !== null && c.error === null && c.previous !== null ?
	    `<p><a href="/${d.serial}.diff">The full diff</a>: every record
added or removed, as text.</p>` : "";
	const copies = d.copies.map((r) => `<tr>
<td>${r.object === null ? `${r.kind === "axfr" ? "AXFR" : "zone file"}
(${NOT_OFFERED})` : `<a href="/${esc(r.object)}">${r.kind === "axfr" ?
	    "AXFR" : "zone file"}</a>`}</td>
<td>${when(r.fetchedAt)}</td>
<td>${esc(r.source)}</td>
<td>${r.quarantined ? `<span class="bad">failed its checks</span>: ${esc(r.detail)}` :
	    r.checks > 0 ? graded(r) : `<span class="dim">${graded(r)}</span>`}</td>
<td><code>${contentText(r)}</code></td>
<td class="num">${size(r.size)}</td>
</tr>`).join("\n");
	const heading = c !== null && c.error === null ?
	    title(headlineOf(c)) : `Root zone ${d.serial}`;
	return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(heading)} - rootchanges</title>
<link rel="alternate" type="text/plain" href="/${d.serial}.txt">
<link rel="alternate" type="application/atom+xml" href="/feed" title="Root zone changes">
${ICON_LINKS}
<style>${STYLE}</style>
</head>
<body>
${nav(ARCHIVE)}${near === "" ? "" : `\n<p class="dim">${near}</p>`}
<h1>${esc(heading)}</h1>

<h2>${c !== null && c.previous !== null && c.error === null ?
	    `What changed since <a href="/${c.previous}">${c.previous}</a>` :
	    "What changed"}</h2>
${prose === "" ? "" : `<p>${esc(prose)}</p>`}
${d.said.length === 0 ? "" : `<ul>\n${d.said.map((s) =>
	    `<li>${esc(s)}</li>`).join("\n")}\n</ul>\n`}${(d.notes ?? [])
	    .map((n) => `${noteHtml(n, 3)}\n`).join("")}${lines}
${full}

${checksHtml(d)}

<h2>Files</h2>
<p>${recordsProse(d, true)}</p>
<table>
<tr><th>File</th><th>Fetched</th><th>From</th><th>Confidence</th><th>Content</th><th>Size</th></tr>
${copies}
</table>
<p class="dim">Each file is gzipped, and is the copy as it was
received.</p>

${footer(contact, `/${d.serial}.txt`)}
</body>
</html>
`;
}

/*
 * What is said of the records served (decision 0010): their file, or
 * why there is none. HTML when html, else text.
 */
function recordsProse(d: RevisionData, html: boolean): string {
	if (d.records === null)
		return "The records are not offered for download: no source " +
		    "whose terms allow it holds the records held with most " +
		    "confidence, or the copies held with most confidence differ.";
	const url = `/${d.serial}.zone.gz`;
	return `${html ? `<a href="${url}">The records</a>` :
	    `The records, ${SITE}${url}`}, gzipped: those held with most ` +
	    "confidence, each once, in canonical order, one per line, " +
	    `content ${html ? `<code>${esc(d.records.slice(0, 12))}</code>` :
	    d.records.slice(0, 12)}. ${html ? `<a href="${url}.json">How ` +
	    "they were made, and why they have that confidence</a>" :
	    `How they were made, and why they have that confidence, ${SITE}` +
	    `${url}.json`}, as JSON. Each copy held is listed after, as it ` +
	    "was received.";
}

/*
 * The comment lines that head the records served for a serial
 * (decision 0010): what they are, how much they are trusted, and
 * which copies hold them. The content digest is that of the lines
 * after these.
 */
export function recordsHeader(serial: number, records: string,
    copies: PageRevision[]): string {
	const same = copies.filter((r) => !r.quarantined &&
	    r.content === records);
	const best = same.reduce((a, r) => r.confidence > a.confidence ? r : a,
	    same[0]);
	const plain = (t: string) => t.replace(/[\u0000-\u001f\u007f]/g, " ");
	return [
		`Root zone ${serial}: its records as rootchanges holds them ` +
		    "with most confidence,",
		`${SITE}/${serial}`,
		"Each record once, in canonical form and order (RFC 4034 " +
		    "section 6.2).",
		`Content digest, the SHA-256 of the lines after these: ${records}`,
		`Confidence: ${best === undefined ? "unknown" : graded(best)}`,
		"How it was made, from which copies, and why it has that " +
		    `confidence, as JSON: ${SITE}/${serial}.zone.gz.json`,
		"Held in this form by:",
		...same.map((r) => `  ${plain(r.source)}, confidence ${graded(r)}`),
	].map((l) => `; ${l}\n`).join("");
}

/* The same as text: the summary, or what stands in for it. */
export function revisionText(d: RevisionData): string {
	const c = d.changes;
	const l: string[] = [];
	if (c !== null && c.error === null)
		l.push(c.summary.replace(/\n$/, ""));
	else
		l.push(`Root zone ${d.serial}`, "", changesProse(d));
	if ((d.notes ?? []).length > 0)
		l.push("", "Notes:", "", ...notesIndented(d.notes ?? [], "> "));
	if (c !== null && c.error === null && c.previous !== null) {
		if (d.lines.length > 0)
			l.push("", churn(c));
		l.push("", `Every record added or removed: ${SITE}/${d.serial}.diff`);
	}
	l.push("", ...checksText(d));
	l.push("", recordsProse(d, false), "", "Files, each gzipped:");
	for (const r of d.copies)
		l.push(`  ${r.object === null ? NOT_OFFERED :
		    `${SITE}/${r.object}`} (${r.kind}, from ${r.source}, ` +
		    `${r.quarantined ? "failed its checks" :
		    `confidence ${graded(r)}`}, content ` +
		    `${contentText(r)})`);
	l.push("", TERMS_LINE);
	return l.join("\n") + "\n";
}

/* How many gaps the coverage page lists, at most. */
export const GAPS_LISTED = 1000;

const KEY = `<p class="dim">Each row is a year, each column a day.
Blue is a day held, and the more it stands out from the page, the more
confidence its least certain revision has: 5 (ZONEMD and DNSSEC), 4
(DNSSEC, and copies that agree), or less; red is a day not held. Hover over a stretch for
its dates, revisions a day and confidence.</p>`;

const NEED_HEAD = ["Year", "Days", "Not held", "One source",
    "Two or more"];

function needRow(y: YearNeed): string[] {
	return [yearLabel(y), thousands(y.days), thousands(y.missing),
	    thousands(y.one), thousands(y.more)];
}

/* The section on where another source would help, as HTML. */
function needHtml(c: Coverage): string {
	if (c.need.length === 0)
		return "";
	return `<h2>Where another source would help</h2>
<p>${esc(needText(c))}</p>
<table>
<tr>${NEED_HEAD.map((h, i) => `<th${i > 0 ? ' class="num"' : ""}>` +
	    `${h}</th>`).join("")}</tr>
${c.need.map((y) => `<tr>${needRow(y).map((v, i) =>
	    `<td${i > 0 ? ' class="num"' : ""}>${v}</td>`).join("")}</tr>`)
	    .join("\n")}
</table>`;
}

export function coveragePage(c: Coverage, contact = CONTACT): string {
	const gaps = c.gaps.slice(0, GAPS_LISTED);
	return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
${REFRESH}
<title>Coverage - rootchanges</title>
<link rel="alternate" type="text/plain" href="/coverage.txt">
${ICON_LINKS}
<style>${STYLE}</style>
</head>
<body>
${nav(ARCHIVE)}
<h1>Coverage</h1>
<p class="lede">Which days the archive holds a revision of the root
zone for, by the date in each serial, from the earliest held to
today.</p>
<p>${esc(coverageText(c))}</p>
${c.filling.length > 0 ? `<p>${esc(fillingText(c))}</p>\n` : ""}${strip(c)}
${KEY}
${needHtml(c)}
<h2>Gaps</h2>
${gaps.length === 0 ? "<p>None.</p>" : `<ul>
${gaps.map((g) => `<li>${esc(runText(g))}</li>`).join("\n")}
</ul>`}
${c.gaps.length > gaps.length ? `<p>And ${thousands(c.gaps.length -
	    gaps.length)} more, the newest; the text form lists them all.</p>` : ""}
${footer(contact, "/coverage.txt")}
</body>
</html>
`;
}

/*
 * Whether a source's terms allow datasets derived from it, as a
 * sentence (decision 0010).
 */
function offered(s: SourceStats): string {
	return s.derived === 1 ? "Its terms allow derived datasets: where " +
	    "it holds a revision's records, they may be downloaded here." :
	    "Nothing derived from it is offered for download here, until " +
	    "its terms are known to allow it; it still counts towards " +
	    "confidence.";
}

export function sourcesPage(list: SourceStats[], contact = CONTACT):
    string {
	return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
${REFRESH}
<title>Sources - rootchanges</title>
<link rel="alternate" type="text/plain" href="/sources.txt">
${ICON_LINKS}
<style>${STYLE}</style>
</head>
<body>
${nav(ARCHIVE)}
<h1>Sources</h1>
<p class="lede">Where the revisions in the archive come from, with
thanks to those who kept them.</p>
${list.length === 0 ? "<p>None yet.</p>" : `<table>
<tr><th>Source</th><th>Held</th><th>Days covered</th></tr>
${list.map((s) => `<tr><td>${sourceLink(s.url, s.title)}</td>` +
	    `<td>${esc(heldText(s))}</td><td>${esc(densityText(s))}</td></tr>`)
	    .join("\n")}
</table>
${list.map((s) => `<h2>${esc(s.title)}</h2>\n<p>${esc(s.credit)}` +
	    `${s.url === "" ? "" : ` ${sourceLink(s.url, s.url)}`}</p>\n` +
	    `<p>Terms: ${esc(s.terms)} ${esc(offered(s))}</p>`).join("\n")}`}
<p class="dim">Days covered counts the days, by the dates in the
serials, from a source's first to its last, and how many of them it
holds a revision for. A serial held from more than one source counts
for each, so these can add up to more than <a href="/coverage">the
coverage</a>, which counts each serial once.</p>
${footer(contact, "/sources.txt")}
</body>
</html>
`;
}

/* A source's title or address, linked if it has an address: a private
 * source has none. */
function sourceLink(url: string, text: string): string {
	return url === "" ? esc(text) : `<a href="${esc(url)}">${esc(text)}</a>`;
}

export function sourcesTextPage(list: SourceStats[]): string {
	return ["# Sources of the rootchanges archive", "",
	    "Where the revisions in the archive come from, with thanks to " +
	    "those who kept them. Days covered counts the days, by the dates " +
	    "in the serials, from a source's first to its last, and how many " +
	    "of them it holds a revision for. A serial held from more than " +
	    "one source counts for each, so these can add up to more than " +
	    "the coverage (/coverage.txt), which counts each serial once.", "",
	    mdRow(["Source", "URL", "Held", "Days covered"]),
	    mdRow(["---", "---", "---", "---"]),
	    ...list.map((s) => mdRow([s.title, s.url === "" ? "-" : s.url, heldText(s),
	    densityText(s)])), "",
	    ...list.flatMap((s) => [`## ${s.title}`, "", s.credit, "",
	    `Terms: ${s.terms} ${offered(s)}`, ""]), TERMS_LINE, ""]
	    .join("\n");
}

/* A note, and what it is about that nothing held matches yet. */
export interface ListedNote {
	note: Note;
	unmatched: About[];
}

const NOTES_LEDE = "What people have written about events in the root " +
    "zone, with links to more, newest first by what each is about. Each " +
    "note is also shown with what it is about: on the revision's page, " +
    "on the events page, and in the feeds. They are kept in git, so " +
    "every change to one is public.";
const NOTES_GIT = "https://github.com/strandkip/rootchanges/tree/main/notes";
const UNMATCHED = "Matches nothing held yet: ";

export function notesPage(list: ListedNote[], contact = CONTACT): string {
	const notes = byDate(list.map((l) => l.note));
	const un = new Map(list.map((l) => [l.note.id, l.unmatched]));
	return `${htmlHead("Notes - rootchanges", "/notes.txt", false)}
${nav(EVENTS)}
<h1>Notes</h1>
<p class="lede">${esc(NOTES_LEDE)} <a href="${NOTES_GIT}">Their
history</a>.</p>
${notes.length === 0 ? "<p>None yet.</p>" : notes.map((n) => {
	const u = un.get(n.id) ?? [];
	return noteHtml(n, 2) + (u.length === 0 ? "" : `\n<p class="bad">` +
	    `${esc(UNMATCHED + u.map(noteAbout).join("; "))}.</p>`);
    }).join("\n")}
${footer(contact, "/notes.txt")}
</body>
</html>
`;
}

export function notesText(list: ListedNote[]): string {
	const un = new Map(list.map((l) => [l.note.id, l.unmatched]));
	return ["# Notes", "", NOTES_LEDE, `Their history: ${NOTES_GIT}`, "",
	    ...(list.length === 0 ? ["None yet.", ""] :
	    byDate(list.map((l) => l.note)).flatMap((n) => {
		const t = noteText(n, SITE), u = un.get(n.id) ?? [];
		return [`## ${t[0]}`, ...t.slice(1), ...(u.length === 0 ? [] :
		    ["", `${UNMATCHED}${u.map(noteAbout).join("; ")}.`]), ""];
	    })), TERMS_LINE, ""].join("\n");
}

const COMPLIANCE_LEDE = "A reference applies only from the date it " +
    "took effect, so the past is never held to a rule written after it. " +
    "An inconsistency is a finding, not an accusation: it says what was " +
    "expected, what was seen, and where the expectation is written.";

/* The checks of a summary, by whose data each looks at, in PARTIES' order. */
function byParty(c: Compliance): { party: Party; checks: CheckSummary[] }[] {
	return PARTIES.map((party) => ({ party, checks: c.checks.filter((s) =>
	    s.check.party === party.id) })).filter((g) => g.checks.length > 0);
}

const partyOf = (id: string) => PARTIES.find((p) => p.id === id) as Party;

/* A check's short name, as a heading. */
function cap(s: string): string {
	return s.charAt(0).toUpperCase() + s.slice(1);
}

function refHtml(r: Reference): string {
	return r.url === "" ? esc(r.text) :
	    `<a href="${esc(r.url)}">${esc(r.text)}</a>`;
}

function newestText(s: CheckSummary): string {
	return s.newest === null ? "Not checked yet." :
	    `Newest, ${s.newest.serial}: ${s.newest.verdict}` +
	    (s.newest.detail === "" ? "." : `, ${s.newest.detail}.`);
}

function spanText(s: CheckSummary): string {
	if (s.first === null || s.last === null)
		return "";
	if (s.first === s.last)
		return `Inconsistent in ${s.first}, whose page says what was ` +
		    "found.";
	return `Inconsistent in revisions from ${s.first} to ${s.last}, not ` +
	    "necessarily throughout; each revision's page says what was found.";
}

/* Serials in text already escaped, as links to their pages. */
function serialLinks(html: string): string {
	return html.replace(/\b([12][0-9]{9})\b/g, "<a href=\"/$1\">$1</a>");
}

/* The window's verdicts, as a sentence. */
function windowText(c: Compliance, s: CheckSummary): string {
	const n = s.counts.consistent + s.counts.inconsistent +
	    s.counts["not checked"];
	const since = c.window.length === 0 ? "" : dayText(c.window[0]);
	if (n === 0)
		return `Nothing checked since ${since} yet.`;
	return `Since ${since}, ${thousands(n)} ` +
	    `revision${n === 1 ? "" : "s"} checked: ` +
	    (["consistent", "inconsistent", "not checked"] as Verdict[])
	    .filter((v) => s.counts[v] > 0)
	    .map((v) => `${thousands(s.counts[v])} ${v}`).join(", ") + ".";
}

/* How far the checks have got, as a sentence. */
export function progressText(c: Compliance): string {
	const p = c.progress;
	if (p.checked === 0)
		return "No revision has been checked yet.";
	if (p.checked >= p.held)
		return `All ${thousands(p.held)} revisions held have been checked.`;
	return `Checked so far: ${thousands(p.checked)} of the ` +
	    `${thousands(p.held)} revisions held, from ${p.first} to ` +
	    `${p.last}. The rest are being checked now, newest first, a few ` +
	    "each minute.";
}

/* The marks: ✓, ✗, – and ·, with blank for a day with nothing held. */
const MARK: Record<Day["state"], string> = { "consistent": "✓",
    "inconsistent": "✗", "not checked": "–", "waiting": "·", "none": " " };

const STRIP_WORDS = "✓ consistent, ✗ inconsistent, – not checked, · " +
    "held but not checked yet; a blank day has no revision held.";

/* A mark from the strip, at its size, for the key beside it. */
function swatch(state: Day["state"]): string {
	const body = state === "consistent" ?
	    '<rect width="14" height="14" rx="3" class="ok"/>' :
	    state === "inconsistent" ? '<rect width="14" height="14" rx="3" ' +
	    'class="fail"/><path d="M4 4l6 6m0 -6l-6 6" class="cross"/>' :
	    state === "not checked" ? '<rect x="1" y="1" width="12" ' +
	    'height="12" rx="3" class="skip"/>' :
	    '<circle cx="7" cy="7" r="2" class="wait"/>';
	return `<svg class="verdicts" width="14" height="14" viewBox="0 0 14 ` +
	    `14" aria-hidden="true">${body}</svg>`;
}

const STRIP_KEY = `<p class="dim">Each column is a day, UTC, its mark
the worst of that day's revisions: ${swatch("consistent")} consistent,
${swatch("inconsistent")} inconsistent, ${swatch("not checked")} not
checked, ${swatch("waiting")} held but not checked yet; a blank day has
no revision held.</p>`;

function dayText(day: number): string {
	const y = Math.floor(day / 10000), m = Math.floor(day / 100) % 100;
	return `${day % 100} ${MONTH_NAMES.slice((m - 1) * 3, m * 3)} ${y}`;
}

/* The window's heading: last month and this. */
function sinceHead(c: Compliance): string {
	return c.window.length === 0 ? "Recently" :
	    `Since ${dayText(c.window[0])}`;
}

const MONTH_NAMES = "JanFebMarAprMayJunJulAugSepOctNovDec";

/* The window as an SVG: a row per check, a column per day. */
export function complianceStrip(c: Compliance): string {
	if (c.window.length === 0)
		return "";
	const LABEL = 128, PITCH = 15, CELL = 12, ROW = 20;
	const groups = byParty(c);
	const rows = groups.length + c.checks.length;
	const w = LABEL + c.window.length * PITCH, h = rows * ROW + 18;
	const out: string[] = [];
	let i = 0;
	for (const g of groups) {
		out.push(`<text x="0" y="${i * ROW + 13}" class="party">` +
		    `${esc(g.party.name)}</text>`);
		i++;
		for (const s of g.checks)
			row(s, i++);
	}
	function row(s: CheckSummary, i: number): void {
		const y = i * ROW + 2;
		out.push(`<text x="0" y="${y + 11}" class="tick">` +
		    `${esc(cap(s.check.name))}</text>`);
		s.days.forEach((d, j) => {
			const x = LABEL + j * PITCH;
			const t = `<title>${esc(`${dayText(d.day)}, ${s.check.name}: ` +
			    (d.state === "waiting" ? "held, not checked yet" :
			    d.state) + (d.n > 0 ? ` (${thousands(d.n)} revision` +
			    `${d.n === 1 ? "" : "s"} held)` : ""))}</title>`;
			if (d.state === "consistent")
				out.push(`<rect x="${x}" y="${y}" width="${CELL}" ` +
				    `height="${CELL}" rx="3" class="ok">${t}</rect>`);
			else if (d.state === "inconsistent")
				out.push(`<g><rect x="${x}" y="${y}" width="${CELL}" ` +
				    `height="${CELL}" rx="3" class="fail"/>` +
				    `<path d="M${x + 3} ${y + 3}l6 6m0 -6l-6 6" ` +
				    `class="cross"/>${t}</g>`);
			else if (d.state === "not checked")
				out.push(`<rect x="${x + 1}" y="${y + 1}" ` +
				    `width="${CELL - 2}" height="${CELL - 2}" rx="3" ` +
				    `class="skip">${t}</rect>`);
			else if (d.state === "waiting")
				out.push(`<circle cx="${x + CELL / 2}" cy="${y + CELL / 2}" ` +
				    `r="2" class="wait">${t}</circle>`);
		});
	}
	/* Each month named under its first day, and marked off from the last. */
	const ty = rows * ROW + 14;
	const first = c.window[0], last = c.window[c.window.length - 1];
	c.window.forEach((day, j) => {
		if (day % 100 !== 1)
			return;
		const x = LABEL + j * PITCH;
		if (j > 0)
			out.push(`<line x1="${x - 1.5}" y1="0" x2="${x - 1.5}" ` +
			    `y2="${ty - 10}" class="month"/>`);
		const m = Math.floor(day / 100) % 100;
		out.push(`<text x="${x}" y="${ty}" class="tick">` +
		    `${MONTH_NAMES.slice((m - 1) * 3, m * 3)} ` +
		    `${Math.floor(day / 10000)}</text>`);
	});
	return `<svg class="strip verdicts" viewBox="0 0 ${w} ${h}" ` +
	    `width="${w}" height="${h}" xmlns="http://www.w3.org/2000/svg" ` +
	    `role="img" ` +
	    `aria-label="Each check's verdicts, day by day, from ` +
	    `${esc(dayText(first))} to ${esc(dayText(last))}">\n` +
	    out.join("\n") + "\n</svg>";
}

/* The same, as text, one line per check. */
function stripText(c: Compliance): string[] {
	if (c.window.length === 0)
		return [];
	const wide = Math.max(...c.checks.map((s) => s.check.name.length));
	/* A bar before each month's first day after the first. */
	const row = (marks: string[]) => marks.map((m, j) => (j > 0 &&
	    c.window[j] % 100 === 1 ? "|" : "") + m).join("");
	return ["```", `${"".padEnd(wide)}  ${dayText(c.window[0])} to ` +
	    dayText(c.window[c.window.length - 1]),
	    ...byParty(c).flatMap((g) => [g.party.name,
	    ...g.checks.map((s) => `  ${cap(s.check.name).padEnd(wide)}  ` +
	    row(s.days.map((d) => MARK[d.state])))]), "```", "",
	    `Each column is a day, UTC, its mark the worst of that day's ` +
	    `revisions, and a bar starts each month: ${STRIP_WORDS}`];
}

export function compliancePage(d: PageData, contact = CONTACT): string {
	const c = d.compliance;
	return themePage(COMPLIANCE, `<p>${esc(COMPLIANCE_LEDE)}</p>
${c === null ? "<p>Nothing checked yet.</p>" : `<h2>${esc(sinceHead(c))}</h2>
${complianceStrip(c)}
${STRIP_KEY}
<p>${esc(progressText(c))}</p>
${byParty(c).map((g) => `<h2>${esc(g.party.name)}</h2>
<p>${esc(g.party.about)}</p>
${g.checks.map((s) => `<h3>${esc(cap(s.check.name))}</h3>
<p>${esc(s.check.title)}.</p>
<p class="dim">Reference: ${s.check.references.map(refHtml).join("; ")}.</p>
<p>${esc(newestText(s)).replace(/^Newest, ([0-9]+)/,
	    "Newest, <a href=\"/$1\">$1</a>")}</p>
<p>${esc(windowText(c, s))}${spanText(s) === "" ? "" :
	    ` ${serialLinks(esc(spanText(s)))}`}</p>`).join("\n")}`).join("\n")}`}`,
	    contact);
}

export function complianceText(d: PageData, contact = CONTACT): string {
	const c = d.compliance;
	return [`# ${COMPLIANCE.name}`, "", COMPLIANCE.about, "",
	    COMPLIANCE_LEDE, "",
	    ...(c === null ? ["Nothing checked yet.", ""] : [
	    `## ${sinceHead(c)}`, "", ...stripText(c), "",
	    progressText(c), "",
	    ...byParty(c).flatMap((g) => [`## ${g.party.name}`, "",
	    g.party.about, "", ...g.checks.flatMap((s) => [
	    `### ${cap(s.check.name)}`, "", `${s.check.title}.`, "",
	    `Reference: ${s.check.references.map((r) => r.url === "" ? r.text :
	    `${r.text} (${r.url})`).join("; ")}.`, "", newestText(s), "",
	    windowText(c, s) + (spanText(s) === "" ? "" : ` ${spanText(s)}`),
	    ""])])]), ...aboutText(contact)].join("\n");
}

/* The size of the root in the newest revision, as a sentence. */
export function sizeSentence(size: SizePoint[]): string {
	const p = size[size.length - 1];
	return p === undefined ? "Nothing worked out yet." :
	    `${p.serial} has ${sizeText(p)}.`;
}

/*
 * A page that is one table: the charts' numbers and the root's keys.
 * Each is described once and given both as Markdown text, for robots,
 * and as HTML, so that the two cannot drift apart.
 */
type Tabled = {
	path: string;		/* "/size"; the text is at path + ".txt" */
	title: string;
	about: string;
	head: string[];
	rows: string[][];
	after: string;		/* a closing sentence, or "" */
	newestFirst: boolean;	/* in HTML; the text stays oldest first */
};

function tabledText(t: Tabled): string {
	return [`# ${t.title}`, "", t.about, "", mdRow(t.head),
	    mdRow(t.head.map(() => "---")), ...t.rows.map(mdRow), "",
	    ...(t.after === "" ? [] : [t.after, ""]), TERMS_LINE, ""]
	    .join("\n");
}

/* A cell: serials link to their revisions, numbers line up. */
function tabledCell(head: string, v: string): string {
	if (head === "Serial" && /^[0-9]+$/.test(v))
		return `<td class="num"><a href="/${v}">${v}</a></td>`;
	return /^[0-9]+$/.test(v) ?
	    `<td class="num">${thousands(Number(v))}</td>` :
	    `<td>${esc(v)}</td>`;
}

function tabledPage(t: Tabled, contact: string): string {
	const rows = t.newestFirst ? [...t.rows].reverse() : t.rows;
	return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
${REFRESH}
<title>${esc(t.title)} - rootchanges</title>
<link rel="alternate" type="text/plain" href="${t.path}.txt">
${ICON_LINKS}
<style>${STYLE}</style>
</head>
<body>
${nav(HISTORY)}
<h1>${esc(t.title)}</h1>
<p class="lede">${esc(t.about)}${t.newestFirst && rows.length > 1 ?
	    " Newest first." : ""}</p>
${rows.length === 0 ? "<p>Nothing worked out yet.</p>" :
	    `${t.after === "" ? "" : `<p>${esc(t.after)}</p>\n`}<table>
<tr>${t.head.map((h) => `<th>${esc(h)}</th>`).join("")}</tr>
${rows.map((r) => `<tr>${r.map((v, i) => tabledCell(t.head[i], v))
	    .join("")}</tr>`).join("\n")}
</table>`}
${footer(contact, `${t.path}.txt`)}
</body>
</html>
`;
}

function sizeTable(size: SizePoint[]): Tabled {
	return { path: "/size", title: "Size of the root zone, day by day",
	    about: "How many TLDs of each type the root zone held, from " +
	    "each day's last revision in the archive. The types are those " +
	    "of IANA's root zone database: Country Code, Generic, Special " +
	    "Use and Test. IDNs, whose names start xn--, are of any type, " +
	    "and are counted among them too.",
	    head: ["Day", "Serial", "TLDs", "ccTLDs", "gTLDs", "Special use",
	    "Test", "IDNs"],
	    rows: size.map((p) => [isoDay(p.day), String(p.serial),
	    String(p.total), String(p.kinds.cc), String(p.kinds.generic),
	    String(p.kinds.special), String(p.kinds.test), String(p.idn)]),
	    after: "", newestFirst: true };
}

function signTable(points: SignPoint[]): Tabled {
	const algs = seen(points, "algorithms");
	const digs = seen(points, "digests");
	return { path: "/dnssec", title: "DNSSEC in the root zone, day by day",
	    about: "How many TLDs had a DS in the root zone, and how many " +
	    "had a DS of each algorithm and of each digest type, from each " +
	    "day's last revision in the archive. A TLD with DS records of " +
	    "two algorithms or digest types counts under both. Every day " +
	    "is here, those before the root zone was signed included; the " +
	    "front page's charts leave those out.",
	    head: ["Day", "Serial", "TLDs", "With a DS",
	    ...algs.map((a) => `${mixName("algorithms", a)} (${a})`),
	    ...digs.map((g) => `${mixName("digests", g)} (${g})`)],
	    rows: points.map((p) => [isoDay(p.day), String(p.serial),
	    String(p.tlds), String(p.signed),
	    ...algs.map((a) => String(p.algorithms[a] ?? 0)),
	    ...digs.map((g) => String(p.digests[g] ?? 0))]),
	    after: points.length === 0 ? "Nothing worked out yet." :
	    `Newest: ${shareText(points[points.length - 1])}.`,
	    newestFirst: true };
}

function keysTable(points: KeyPoint[]): Tabled {
	return { path: "/keys", title: "The root zone's own keys",
	    about: "Each DNSKEY at the apex of the root zone, and what it " +
	    "did, from the first revision in the archive with the key doing " +
	    "that to the last. A key's tag is given without the REVOKE flag, " +
	    "so a key keeps its tag once revoked. A KSK has the SEP flag; a " +
	    "ZSK does not. Signing the zone means signing its SOA. " +
	    "The root zone's KSKs are named, as IANA names them, by the year " +
	    "each was made, with their tags beside the name.",
	    head: ["Key", "Doing", "From", "Serial", "To", "Serial"],
	    rows: keySpans(points).map((s) => [keyText(s.key), s.doing,
	    isoDay(s.from.day), String(s.from.serial), isoDay(s.to.day),
	    String(s.to.serial)]),
	    after: keySentence(points), newestFirst: false };
}

/* Every day's numbers: the chart's table. */
export function sizeTextPage(size: SizePoint[]): string {
	return tabledText(sizeTable(size));
}

export function sizePage(size: SizePoint[], contact = CONTACT): string {
	return tabledPage(sizeTable(size), contact);
}

/* Every day's DNSSEC numbers: the charts' table. */
export function signTextPage(points: SignPoint[]): string {
	return tabledText(signTable(points));
}

export function signPage(points: SignPoint[], contact = CONTACT): string {
	return tabledPage(signTable(points), contact);
}

export function keysTextPage(points: KeyPoint[]): string {
	return tabledText(keysTable(points));
}

export function keysPage(points: KeyPoint[], contact = CONTACT): string {
	return tabledPage(keysTable(points), contact);
}

export function coverageTextPage(c: Coverage): string {
	return ["# Coverage of the rootchanges archive", "",
	    "Which days the archive holds a revision of the root zone for, " +
	    "by the date in each serial (YYYYMMDDNN), from the earliest held " +
	    "to today.", "", coverageText(c), "",
	    ...(c.filling.length > 0 ? [fillingText(c), ""] : []),
	    ...(c.need.length > 0 ? ["## Where another source would help", "",
	    needText(c), "", mdRow(NEED_HEAD), mdRow(NEED_HEAD.map(() => "---")),
	    ...c.need.map((y) => mdRow(needRow(y))), ""] : []),
	    "## Gaps", "",
	    ...(c.gaps.length === 0 ? ["None."] :
	    c.gaps.map((g) => `- ${runText(g)}`)), "", TERMS_LINE, ""]
	    .join("\n");
}
