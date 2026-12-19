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
 * The front page: what the archive holds, newest first, with each
 * revision's file to download; how the servers answered; and recent
 * problems. Plain HTML, no JavaScript.
 */

import { type History, type Server } from "./servers.ts";

export interface PageRevision {
	serial: number;
	kind: string;
	source: string;
	fetchedAt: number;
	size: number;
	verified: boolean;
	detail: string;
	object: string;
	quarantined: boolean;
}

export interface PageData {
	revisions: PageRevision[];
	count: number;
	servers: { server: Server; h: History | undefined }[];
	problems: { at: number; text: string }[];
	now: number;
}

export const CSP = "default-src 'none'; style-src 'unsafe-inline'; " +
    "img-src 'self'; base-uri 'none'; form-action 'none'; " +
    "frame-ancestors 'none'";

export function esc(s: string): string {
	return s.replace(/&/g, "&amp;").replace(/</g, "&lt;")
	    .replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

export function when(ms: number): string {
	return new Date(ms).toISOString().replace("T", " ").slice(0, 16) +
	    " UTC";
}

function size(n: number): string {
	return n >= 1024 * 1024 ? `${(n / 1024 / 1024).toFixed(1)} MB` :
	    `${Math.round(n / 1024)} KB`;
}

const STYLE = `
:root { color-scheme: light dark; --fg: #1d1d1f; --bg: #fdfdfb;
  --dim: #6b6b70; --line: #ddd; --bad: #b3261e; }
@media (prefers-color-scheme: dark) { :root { --fg: #e8e8ea;
  --bg: #161618; --dim: #9a9aa0; --line: #333; --bad: #f2b8b5; } }
body { font: 16px/1.5 system-ui, sans-serif; color: var(--fg);
  background: var(--bg); max-width: 60rem; margin: 2rem auto;
  padding: 0 1rem; }
h1 { font-size: 1.6rem; margin-bottom: 0.2rem; }
h2 { font-size: 1.15rem; margin-top: 2rem; }
p.lede { color: var(--dim); margin-top: 0; }
table { border-collapse: collapse; width: 100%; font-size: 0.9rem; }
th, td { text-align: left; padding: 0.3rem 0.6rem 0.3rem 0;
  border-bottom: 1px solid var(--line); vertical-align: top; }
td.num { font-variant-numeric: tabular-nums; }
.bad { color: var(--bad); }
.dim { color: var(--dim); }
footer { margin-top: 3rem; font-size: 0.85rem; color: var(--dim); }
a { color: inherit; }
`;

export function frontPage(d: PageData): string {
	const revs = d.revisions.map((r) => `<tr>
<td class="num"><a href="/${esc(r.object)}">${r.serial}</a></td>
<td>${when(r.fetchedAt)}</td>
<td>${r.quarantined ? '<span class="bad">failed its checks</span>' :
	    r.verified ? "ZONEMD and DNSSEC" : '<span class="dim">unchecked</span>'}</td>
<td>${esc(r.source)}</td>
<td class="num">${size(r.size)}</td>
</tr>`).join("\n");
	const servers = d.servers.map(({ server: s, h }) => {
		const ok = h?.lastOk, fail = h?.lastFail;
		const state = ok === undefined && fail === undefined ?
		    '<span class="dim">not yet asked</span>' :
		    fail === undefined || (ok !== undefined && ok > fail) ?
		    `answered ${when(ok as number)}` :
		    `<span class="bad">failed ${when(fail)}</span>: ` +
		    esc(h?.lastError ?? "");
		return `<tr><td>${esc(s.name)}</td><td>${esc(s.address)}</td>` +
		    `<td class="num">${h?.lastSerial ?? ""}</td><td>${state}</td></tr>`;
	}).join("\n");
	const problems = d.problems.length === 0 ? "<p>None.</p>" :
	    "<table>\n" + d.problems.map((p) =>
	    `<tr><td>${when(p.at)}</td><td>${esc(p.text)}</td></tr>`)
	    .join("\n") + "\n</table>";
	return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>rootchanges</title>
<style>${STYLE}</style>
</head>
<body>
<h1>rootchanges</h1>
<p class="lede">Every revision of the DNS root zone, kept as it was
published, and in time what changed in each.</p>

<p>Every fifteen minutes this asks root servers and ICANN's transfer
servers for the root zone's serial. When a new one appears it fetches
the zone, from <a href="https://www.internic.net/domain/root.zone">the
file IANA publishes</a> or by zone transfer, checks its ZONEMD and the
DNSSEC signatures over it, and keeps it, byte for byte, for good.
${d.count} revision${d.count === 1 ? "" : "s"} so far. Pictures of how
the root has changed, and summaries of each revision, are to come.</p>

<h2>Newest revisions</h2>
${d.revisions.length === 0 ? "<p>None yet.</p>" : `<table>
<tr><th>Serial</th><th>Fetched</th><th>Checked</th><th>From</th><th>Size</th></tr>
${revs}
</table>`}
<p class="dim">Each file is gzipped. A zone file is as IANA served it;
an AXFR is the DNS messages as the server sent them, each after its
two-octet length, as on the wire.</p>

<h2>Servers</h2>
<table>
<tr><th>Name</th><th>Address</th><th>Last serial</th><th>Last asked</th></tr>
${servers}
</table>
<p class="dim">E and F are not expected to answer: their addresses are
on Cloudflare's edge, where a Cloudflare Worker such as this cannot
reach them, because Cloudflare provides additional infrastructure that
supports them. E is run by NASA, F by ISC.</p>

<h2>Recent problems</h2>
${problems}

<footer>
<p>The root zone is published by IANA; this is not an IANA or ICANN
service. Source, design, and where to report problems or suggestions:
<a href="https://github.com/strandkip/rootchanges">github.com/strandkip/rootchanges</a>.</p>
</footer>
</body>
</html>
`;
}
