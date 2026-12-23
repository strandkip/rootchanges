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
 * Pictures in feed posts (decision 0015, part 3): which visualisation
 * goes with a revision's events, drawn as it stood at that revision,
 * and turned into a PNG once, by Browser Run through the Worker's
 * browser binding, then kept in R2 under derived/pictures/.
 */

import { CHART_STYLE } from "./chart.ts";
import { type ComplianceRows, daysTo, summarise } from "./compliance.ts";
import { normalSerial, serialDate, STRIP_STYLE } from "./coverage.ts";
import { doing, keyChart, type KeyPoint, keyPoints, type KeyRow,
    firstOfLast, lastDays }
    from "./keys.ts";
import { type ApexKey } from "./stats.ts";
import { complianceStrip, VERDICT_STYLE } from "./page.ts";
import { mixChart, shareChart, signPoints, type SignRow } from "./signing.ts";
import { sizeChart, sizePoints, type SizeRow } from "./size.ts";
import { type ChangeRow, type EventKey } from "./store.ts";

export const PICTURES = ["tlds", "ksk", "zsk", "ds", "algorithms",
    "digests", "compliance"] as const;
export type Picture = typeof PICTURES[number];

/* What each shows, for its alt text and its caption. */
export const CAPTIONS: Record<Picture, string> = {
	tlds: "TLDs in the root zone",
	ksk: "The root zone's KSKs",
	zsk: "The root zone's ZSKs over six months",
	ds: "The share of TLDs with a DS",
	algorithms: "TLDs with a DS, by algorithm",
	digests: "TLDs with a DS, by digest type",
	compliance: "Each check's verdicts over a month",
};

/* How far back the ZSK picture goes: six months, in days. */
export const ZSK_DAYS = 183;

/*
 * How far back the compliance picture goes, in days: a month, not the
 * page's two, so that it fits the picture's width.
 */
export const COMPLIANCE_DAYS = 31;

/* Each key's role and what it does, to see which changed. */
function roles(p: KeyPoint | undefined, ksk: boolean): string {
	return (p?.keys ?? []).filter((k: ApexKey) => k.ksk === ksk)
	    .map((k) => `${k.algorithm}-${k.tag}:${doing(k)}`).sort().join(",");
}

/*
 * The pictures for a revision's events: every visualisation that
 * relates to any of them (Joe, 23 December 2026), in this order: a TLD
 * added or removed, the KSKs, the ZSKs, the three DS charts, then
 * compliance. A key event gets the KSK or ZSK picture by which keys
 * changed from the revision before, which the events say only in words;
 * neither, if the keys are not known.
 */
export function picturesFor(events: { kind: string }[],
    keys: { now: KeyRow | null; before: KeyRow | null }): Picture[] {
	const kinds = new Set(events.map((e) => e.kind));
	const out: Picture[] = [];
	if (kinds.has("tld-added") || kinds.has("tld-removed"))
		out.push("tlds");
	if (kinds.has("key-added") || kinds.has("key-removed") ||
	    kinds.has("key-revoked")) {
		const [now] = keyPoints(keys.now === null ? [] : [keys.now]);
		const [before] = keyPoints(keys.before === null ? [] :
		    [keys.before]);
		if (now !== undefined && before !== undefined) {
			if (roles(now, true) !== roles(before, true))
				out.push("ksk");
			if (roles(now, false) !== roles(before, false))
				out.push("zsk");
		}
	}
	if (["signed", "unsigned", "ds", "ds-algorithm"].some((k) =>
	    kinds.has(k)))
		out.push("ds", "algorithms", "digests");
	if (kinds.has("compliance"))
		out.push("compliance");
	return out;
}

/* The revisions up to and including one, by their normal forms. */
function upTo<T extends { serial: number }>(rows: T[], serial: number): T[] {
	const n = normalSerial(serial);
	return n === null ? [] : rows.filter((r) => {
		const m = normalSerial(r.serial);
		return m !== null && m <= n;
	});
}

/*
 * A picture's chart, as it stood at a revision: "" if there is nothing.
 * The compliance picture is drawn by complianceChart instead.
 */
export function pictureChart(which: Exclude<Picture, "compliance">,
    serial: number, rows: (SizeRow & SignRow & KeyRow)[]): string {
	const held = upTo(rows, serial);
	if (which === "tlds")
		return sizeChart(sizePoints(held));
	if (which === "ds")
		return shareChart(signPoints(held));
	if (which === "algorithms" || which === "digests")
		return mixChart(signPoints(held), which);
	const points = keyPoints(held);
	if (which === "ksk")
		return keyChart(points);
	return keyChart(lastDays(points, ZSK_DAYS), false,
	    firstOfLast(points, ZSK_DAYS), points);
}

/* The month to a revision's day, UTC, or none if its serial is no date. */
export function complianceWindow(serial: number): number[] {
	const date = serialDate(serial);
	return date === null ? [] : daysTo(date, COMPLIANCE_DAYS);
}

/*
 * The compliance picture: the strip of every check's verdicts, as it
 * stood at a revision, from rows that the store bounded by it.
 */
export function complianceChart(serial: number, rows: ComplianceRows):
    string {
	const w = complianceWindow(serial);
	return w.length === 0 ? "" : complianceStrip(summarise(rows, w));
}

/*
 * The page Browser Run photographs: the chart alone, with its caption,
 * light, on white, a fixed width. Nothing in it is fetched.
 */
export function pictureHtml(which: Picture, serial: number,
    chart: string): string {
	return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<style>
:root { color-scheme: light; --fg: #1d1d1f; --bg: #ffffff; --dim: #6b6b70;
  --line: #ddd; --s1: #257de0; --s2: #f47230; --s3: #00b894;
  --s4: #f2a600; --s5: #ee7fac; --s6: #008a17; --s7: #6a4ce2;
  --s8: #ec4647; --bad: #b3261e; }
body { margin: 0; background: var(--bg); color: var(--fg);
  font: 15px/1.4 system-ui, sans-serif; }
#picture { width: 760px; padding: 16px 20px 12px; }
#picture p { margin: 0 0 8px; font-weight: 600; }
#picture p span { font-weight: 400; color: var(--dim); }
${CHART_STYLE}
${STRIP_STYLE}
${VERDICT_STYLE}
svg.chart .hit:hover { fill: transparent; }
</style>
</head>
<body>
<div id="picture">
<p>${CAPTIONS[which]} <span>to root zone ${serial}, rootchanges.org</span></p>
${chart}
</div>
</body>
</html>
`;
}

/* A revision's picture's address: /SERIAL/NAME.png. */
export const PICTURE_PATH = new RegExp(
    `^/([1-9][0-9]{0,9})/(${PICTURES.join("|")})\\.png$`);

/* How long a claim to draw a picture holds off others, in ms. */
export const CLAIM_MS = 120_000;

/* Where a picture is kept, in R2. */
export const pictureKey = (serial: number, which: Picture) =>
    `derived/pictures/${serial}/${which}.png`;

/* Browser Run's quick actions, through the Worker's browser binding. */
export interface Browser {
	quickAction(action: "screenshot", options: object): Promise<Response>;
}

/* The PNG of a picture's page, from Browser Run. */
export async function render(browser: Browser, html: string):
    Promise<ArrayBuffer> {
	const res = await browser.quickAction("screenshot", {
		html,
		viewport: { width: 800, height: 600, deviceScaleFactor: 2 },
		selector: "#picture",
	});
	if (!res.ok)
		throw new Error(`Browser Run answered ${res.status}`);
	const png = await res.arrayBuffer();
	const sig = new Uint8Array(png.slice(0, 8));
	if (sig.length < 8 || sig[0] !== 0x89 || sig[1] !== 0x50 ||
	    sig[2] !== 0x4e || sig[3] !== 0x47)
		throw new Error("Browser Run's answer is not a PNG");
	return png;
}

/* What drawing a picture needs of the store. */
export interface PictureStore {
	object(key: string): Promise<{ body: ReadableStream } | null>;
	feedChange(serial: number): Promise<ChangeRow | null>;
	eventsOf(serials: number[]): Promise<Map<number, EventKey[]>>;
	keysOf(serials: number[]): Promise<Map<number, KeyRow>>;
	statRows(): Promise<(SizeRow & SignRow & KeyRow)[]>;
	complianceRows(from: number, to?: number): Promise<ComplianceRows>;
	complianceOf(serial: number): Promise<{ check: string }[]>;
	putPicture(key: string, png: ArrayBuffer): Promise<void>;
	/* Claim the drawing of a picture: false if another holds it. */
	claimPicture(key: string, now: number, hold: number): Promise<boolean>;
	releasePicture(key: string): Promise<void>;
	problem(at: number, text: string): Promise<void>;
}

export type Drawn = { png: ReadableStream | ArrayBuffer } |
    { status: 404 | 503; text: string };

const NOT_FOUND: Drawn = { status: 404, text: "Not found\n" };

/*
 * A picture: from R2 if it has been drawn, or drawn now, once, and
 * kept. Only a picture that one of /feed's revisions carries is drawn,
 * so nothing a client asks for can run up the browser's hours.
 */
export async function drawPicture(store: PictureStore,
    browser: Browser | undefined, serial: number, which: Picture,
    now: number): Promise<Drawn> {
	const key = pictureKey(serial, which);
	const kept = await store.object(key);
	if (kept !== null)
		return { png: kept.body };
	const row = await store.feedChange(serial);
	if (row === null || row.previous === null)
		return NOT_FOUND;
	const [evs, keys] = await Promise.all([store.eventsOf([serial]),
	    store.keysOf([serial, row.previous])]);
	if (!picturesFor(evs.get(serial) ?? [], { now: keys.get(serial) ?? null,
	    before: keys.get(row.previous) ?? null }).includes(which))
		return NOT_FOUND;
	if (browser === undefined)
		return { status: 503, text: "No browser to draw it with\n" };
	/*
	 * Drawn only once its own numbers are worked out, so that the chart
	 * ends where its caption says.
	 */
	const chart = which === "compliance" ?
	    await complianceOf(store, serial) : await statsOf(store, which, serial);
	if (chart === null)
		return { status: 503, text: "Not worked out yet: try again later\n" };
	if (chart === "")
		return NOT_FOUND;
	/* One drawing at a time, however many ask at once. */
	if (!await store.claimPicture(key, now, CLAIM_MS))
		return { status: 503, text: "Being drawn: try again shortly\n" };
	let png: ArrayBuffer;
	try {
		png = await render(browser, pictureHtml(which, serial, chart));
		await store.putPicture(key, png);
	} catch (e) {
		await store.problem(now, `Drawing the ${which} picture for ` +
		    `${serial}: ${e instanceof Error ? e.message : String(e)}`);
		return { status: 503, text: "Not drawn yet: try again later\n" };
	} finally {
		await store.releasePicture(key);
	}
	return { png };
}

/* A picture of the stats' charts, or null if they are not worked out. */
async function statsOf(store: PictureStore,
    which: Exclude<Picture, "compliance">, serial: number):
    Promise<string | null> {
	const rows = await store.statRows();
	return rows.some((r) => r.serial === serial) ?
	    pictureChart(which, serial, rows) : null;
}

/* The compliance picture, or null if the revision is not checked yet. */
async function complianceOf(store: PictureStore, serial: number):
    Promise<string | null> {
	const w = complianceWindow(serial);
	if (w.length === 0)
		return "";
	if ((await store.complianceOf(serial)).length === 0)
		return null;
	return complianceChart(serial, await store.complianceRows(w[0],
	    normalSerial(serial) ?? undefined));
}

/*
 * The answer to a request for a picture: a HEAD as its GET would be,
 * without the body. A picture never changes once drawn.
 */
export function pictureResponse(d: Drawn, head: boolean,
    headers: (type: string) => Headers): Response {
	if ("text" in d)
		return new Response(head ? null : d.text, { status: d.status,
		    headers: headers("text/plain; charset=utf-8") });
	const h = headers("image/png");
	h.set("cache-control", "max-age=31536000, immutable");
	return new Response(head ? null : d.png, { headers: h });
}
