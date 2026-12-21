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
 * Compliance (decision 0013): each revision checked against what
 * governs the root zone, each check citing its reference. A check
 * gives a verdict per revision: consistent, inconsistent, or not
 * checked, with why. A reference applies only to revisions from the
 * date it took effect, so that the past is never held to a rule written
 * after it. Limits are applied as their references write them.
 */

import { nameText } from "./name.ts";
import { rdataText } from "./present.ts";
import { algorithmName, digestName } from "./registry.ts";
import { type RR } from "./zone.ts";
import { type Event } from "./events.ts";

const A = 1, NS = 2, SOA = 6, AAAA = 28, DS = 43, RRSIG = 46, NSEC = 47,
    DNSKEY = 48, ZONEMD = 63;

export type Verdict = "consistent" | "inconsistent" | "not checked";

export interface Result {
	check: string;		/* a Check's id */
	verdict: Verdict;
	detail: string;		/* what was seen, or why it was not checked */
}

export interface Reference {
	text: string;
	url: string;
}

export interface Check {
	id: string;
	name: string;		/* short, lower case unless a proper noun */
	group: number;		/* decision 0013's groups */
	title: string;
	references: Reference[];
}

const rfc = (n: number, section?: string): Reference => ({
	text: `RFC ${n}${section === undefined ? "" : `, section ${section}`}`,
	url: `https://www.rfc-editor.org/rfc/rfc${n}` +
	    (section === undefined ? "" : `#section-${section}`),
});

const ALG_REGISTRY: Reference = { text: "IANA, DNS Security Algorithm " +
    "Numbers, its \"Use for DNSSEC Signing\" column (RFC 9904, RFC 9905)",
    url: "https://www.iana.org/assignments/dns-sec-alg-numbers/" };
const DIGEST_REGISTRY: Reference = { text: "IANA, Digest Algorithms, its " +
    "\"Use for DNSSEC Delegation\" column (RFC 9904, RFC 9905)",
    url: "https://www.iana.org/assignments/ds-rr-types/" };

export const CHECKS: Check[] = [
	{ id: "serial", name: "serial", group: 1,
	    title: "The serial increases, in serial number arithmetic",
	    references: [rfc(1034, "4.3.5"), rfc(1982)] },
	{ id: "delegation-only", name: "delegation-only", group: 1,
	    title: "The root zone is delegation-only: beside its apex's own " +
	    "records (SOA, NS, DNSKEY, ZONEMD, NSEC and RRSIG) it holds only " +
	    "delegations (NS, DS, NSEC and RRSIG at each TLD) and address " +
	    "records below a zone cut, whether or not an NS record names them " +
	    "(those it does are glue); an address under no delegation is " +
	    "orphan glue",
	    references: [{ text: "observed practice: no published list of " +
	    "the types allowed in the root zone was found", url: "" },
	    { text: "RFC 9499, section 7 (glue, zone cut, delegation)",
	    url: "https://www.rfc-editor.org/rfc/rfc9499#section-7" },
	    rfc(9471),
	    { text: "SSAC, SAC048, section 4.2 (orphan glue)",
	    url: "https://www.icann.org/en/system/files/files/sac-048-en.pdf" },
	    { text: "IANA, Technical requirements for authoritative name " +
	    "servers (delegations: NS, DS and glue)",
	    url: "https://www.iana.org/help/nameserver-requirements" },
	    { text: "RZERC003, Adding Zone Data Protections to the Root " +
	    "Zone (ZONEMD at the apex)",
	    url: "https://community.icann.org/x/wwDyF" }] },
	{ id: "ds-algorithm", name: "DS algorithms", group: 2,
	    title: "No TLD's DS records are for an algorithm that must not be " +
	    "used for signing",
	    references: [rfc(8624, "3.1"), ALG_REGISTRY] },
	{ id: "ds-digest", name: "DS digests", group: 2,
	    title: "No TLD's DS records use a digest type that must not be " +
	    "used for delegation",
	    references: [rfc(8624, "3.3"), DIGEST_REGISTRY] },
	{ id: "root-keys", name: "root zone keys", group: 2,
	    title: "The root zone's own keys use algorithms that are neither " +
	    "MUST NOT nor NOT RECOMMENDED for signing",
	    references: [rfc(8624, "3.1"), ALG_REGISTRY] },
];

/*
 * The usage levels for signing and for delegation, by the reference in
 * force: RFC 8624 from its publication on 11 June 2019, and the IANA
 * registries' columns, as RFC 9904 and RFC 9905 set them, from their
 * publication on 1 December 2025. Before RFC 8624 nothing written gave
 * levels for these, so nothing is checked.
 */
interface Levels {
	from: number;
	reference: string;
	signing: Record<number, string>;
	delegation: Record<number, string>;
}

const LEVELS: Levels[] = [
	{ from: Date.UTC(2025, 11, 1), reference: "RFC 9904 and RFC 9905, in " +
	    "the IANA registries",
	    signing: { 1: "MUST NOT", 3: "MUST NOT", 5: "MUST NOT",
	    6: "MUST NOT", 7: "MUST NOT", 8: "RECOMMENDED",
	    10: "NOT RECOMMENDED", 12: "MUST NOT", 13: "RECOMMENDED", 14: "MAY",
	    15: "RECOMMENDED", 16: "MAY", 17: "MAY", 18: "MAY", 19: "MAY",
	    23: "MAY" },
	    delegation: { 0: "MUST NOT", 1: "MUST NOT", 2: "RECOMMENDED",
	    3: "MUST NOT", 4: "MAY", 5: "MAY", 6: "MAY" } },
	{ from: Date.UTC(2019, 5, 11), reference: "RFC 8624",
	    signing: { 1: "MUST NOT", 3: "MUST NOT", 5: "NOT RECOMMENDED",
	    6: "MUST NOT", 7: "NOT RECOMMENDED", 8: "MUST",
	    10: "NOT RECOMMENDED", 12: "MUST NOT", 13: "MUST", 14: "MAY",
	    15: "RECOMMENDED", 16: "MAY" },
	    delegation: { 0: "MUST NOT", 1: "MUST NOT", 2: "MUST",
	    3: "MUST NOT", 4: "MAY" } },
];

function levelsAt(at: number): Levels | null {
	return LEVELS.find((l) => at >= l.from) ?? null;
}

/* serial2 > serial1 in RFC 1982's arithmetic, 32 bits. */
export function serialAfter(s1: number, s2: number): boolean {
	const d = (s2 - s1) >>> 0;
	return d !== 0 && d < 0x80000000;
}

/* At most this many examples in a detail. */
const EXAMPLES = 5;

function examples(xs: string[]): string {
	const sorted = [...new Set(xs)].sort();
	return sorted.slice(0, EXAMPLES).join(", ") + (sorted.length >
	    EXAMPLES ? ` and ${sorted.length - EXAMPLES} more` : "");
}

const owner = (rr: RR) => nameText(rr.owner);

/*
 * In RFC 9499's terms (section 7, after RFC 1034): a delegation is an
 * NS RRset, made at a zone cut, so in the root zone a TLD is delegated
 * if and only if it has NS records. Glue is the address records of
 * name servers whose names are below a cut. An address below a cut that
 * no NS record names is not glue, but is just as harmless, so it is
 * consistent and only mentioned (Joe, 21 December 2026). An address
 * under no cut is the root zone's own data: orphan glue, as SAC048
 * section 4.2 has it, "when the delegation point NS record referencing
 * it is removed".
 */
function delegationOnly(rrs: RR[]): Result {
	const delegated = new Set(rrs.filter((r) => r.type === NS &&
	    r.owner.length === 1).map(owner));
	const targets = new Set(rrs.filter((r) => r.type === NS)
	    .map((r) => rdataText(NS, r.rdata).toLowerCase()));
	const bad: string[] = [], orphans: string[] = [], uncut: string[] = [],
	    unnamed: string[] = [];
	for (const r of rrs) {
		const o = owner(r), type = r.type;
		if (r.owner.length === 0) {
			if (![SOA, NS, DNSKEY, ZONEMD, NSEC, RRSIG].includes(type))
				bad.push(`${o} ${typeName(type)}`);
			continue;
		}
		const cut = delegated.has(nameText(r.owner.slice(-1)));
		if (type === A || type === AAAA) {
			if (!cut)
				orphans.push(`${o} ${typeName(type)}`);
			else if (!targets.has(o))
				unnamed.push(`${o} ${typeName(type)}`);
		} else if (r.owner.length === 1 && !cut && [DS, NSEC,
		    RRSIG].includes(type))
			uncut.push(`${o} ${typeName(type)}`);
		else if (!(cut && r.owner.length === 1 &&
		    [NS, DS, NSEC, RRSIG].includes(type)))
			bad.push(`${o} ${typeName(type)}`);
	}
	const found = [...(bad.length === 0 ? [] : ["records that are " +
	    `neither the apex's own nor part of a delegation: ` +
	    examples(bad)]),
	    ...(uncut.length === 0 ? [] : ["DS, NSEC or RRSIG records at a " +
	    `TLD with no delegation: ${examples(uncut)}`]),
	    ...(orphans.length === 0 ? [] : ["orphan glue, addresses under " +
	    "no delegation and so data of the root zone itself: " +
	    examples(orphans)])];
	const also = unnamed.length === 0 ? "" : "addresses below a zone " +
	    `cut that no NS record names, so not glue: ${examples(unnamed)}`;
	return found.length === 0 ? { check: "delegation-only",
	    verdict: "consistent", detail: also } : { check: "delegation-only",
	    verdict: "inconsistent", detail: [...found, ...(also === "" ? [] :
	    [also])].join("; ") };
}

const TYPES: Record<number, string> = { 1: "A", 2: "NS", 5: "CNAME",
    6: "SOA", 12: "PTR", 15: "MX", 16: "TXT", 28: "AAAA", 43: "DS",
    46: "RRSIG", 47: "NSEC", 48: "DNSKEY", 50: "NSEC3", 63: "ZONEMD" };
const typeName = (t: number) => TYPES[t] ?? `TYPE${t}`;

/* Each TLD's DS records' algorithm or digest, by TLD. */
function dsBy(rrs: RR[], octet: number): Map<number, Set<string>> {
	const m = new Map<number, Set<string>>();
	for (const r of rrs)
		if (r.type === DS && r.owner.length === 1 && r.rdata.length > octet) {
			const n = r.rdata[octet];
			const s = m.get(n) ?? new Set<string>();
			s.add(owner(r).replace(/\.$/, ""));
			m.set(n, s);
		}
	return m;
}

function levelCheck(id: string, at: number, by: Map<number, Set<string>>,
    table: (l: Levels) => Record<number, string>, name: (n: number) => string,
    bad: string[], what: string): Result {
	const l = levelsAt(at);
	if (l === null)
		return { check: id, verdict: "not checked", detail: "no reference " +
		    "in force: RFC 8624 was published on 11 June 2019" };
	const found: string[] = [], unknown: string[] = [];
	for (const [n, tlds] of [...by].sort(([a], [b]) => a - b)) {
		const level = table(l)[n];
		if (level === undefined)
			unknown.push(name(n));
		if (level !== undefined && bad.includes(level))
			found.push(`${name(n)} (${level}, ${l.reference})` +
			    (what === "" ? "" : `: ${tlds.size} ${what}` +
			    `${tlds.size === 1 ? "" : "s"}, ` +
			    examples([...tlds].map((t) => `.${t}`))));
	}
	/*
	 * A code the reference gives no level, such as one assigned after
	 * it, cannot be held to it: the detail says so, and the verdict
	 * rests on the codes it covers.
	 */
	const also = unknown.length === 0 ? "" : "; the reference gives " +
	    `no level for ${unknown.join(", ")}, so ${unknown.length === 1 ?
	    "it is" : "they are"} not checked`;
	return found.length === 0 ? { check: id, verdict: "consistent",
	    detail: `as ${l.reference} has it${also}` } : { check: id,
	    verdict: "inconsistent", detail: found.join("; ") + also };
}

/*
 * A revision's results. at is the revision's date, which decides the
 * references in force; previous is the serial before it in the
 * archive, or null.
 */
export function checkRevision(serial: number, previous: number | null,
    at: number, rrs: RR[]): Result[] {
	const out: Result[] = [];
	out.push(previous === null ? { check: "serial", verdict: "not checked",
	    detail: "the first revision in the archive" } :
	    serialAfter(previous, serial) ? { check: "serial",
	    verdict: "consistent", detail: `after ${previous}` } :
	    { check: "serial", verdict: "inconsistent",
	    detail: `not after ${previous}, the revision before it` });
	out.push(delegationOnly(rrs));
	out.push(levelCheck("ds-algorithm", at, dsBy(rrs, 2), (l) => l.signing,
	    algorithmName, ["MUST NOT"], "TLD"));
	out.push(levelCheck("ds-digest", at, dsBy(rrs, 3), (l) => l.delegation,
	    digestName, ["MUST NOT"], "TLD"));
	const keys = new Map<number, Set<string>>();
	for (const r of rrs)
		if (r.type === DNSKEY && r.owner.length === 0 && r.rdata.length > 3) {
			const s = keys.get(r.rdata[3]) ?? new Set<string>();
			s.add("the root zone");
			keys.set(r.rdata[3], s);
		}
	out.push(keys.size === 0 ? { check: "root-keys",
	    verdict: "not checked", detail: "the root zone was not signed" } :
	    levelCheck("root-keys", at, keys, (l) => l.signing, algorithmName,
	    ["MUST NOT", "NOT RECOMMENDED"], ""));
	return out;
}

/* What a check found on one day: its worst verdict, of n revisions. */
export type DayState = Verdict | "waiting" | "none";

export interface Day {
	day: number;		/* YYYYMMDD, UTC */
	state: DayState;	/* "waiting": held, not checked yet; "none": not held */
	n: number;		/* revisions held that day */
}

/* One check's results across the revisions shown. */
export interface CheckSummary {
	check: Check;
	/* Over the window: verdicts, and the days, oldest first. */
	counts: Record<Verdict, number>;
	days: Day[];
	newest: { serial: number; verdict: Verdict; detail: string } | null;
	/* The first and newest revisions found inconsistent, if any. */
	first: number | null;
	last: number | null;
}

/* How far the checks have got through the revisions held. */
export interface Progress {
	checked: number;
	held: number;
	first: number | null;	/* the oldest and newest serials checked */
	last: number | null;
}

export interface Compliance {
	window: number[];	/* its days, YYYYMMDD, oldest first */
	checks: CheckSummary[];
	progress: Progress;
}

/*
 * The days a compliance page covers, YYYYMMDD: from the first of last
 * month, UTC, to now's day, so that the last whole calendar month is
 * always there with this one so far (Joe, 21 December 2026).
 */
export function windowDays(now: number): number[] {
	const today = new Date(now);
	const out: number[] = [];
	for (let t = Date.UTC(today.getUTCFullYear(), today.getUTCMonth() - 1,
	    1); t <= now; t += 86_400_000) {
		const d = new Date(t);
		out.push(d.getUTCFullYear() * 10000 + (d.getUTCMonth() + 1) * 100 +
		    d.getUTCDate());
	}
	return out;
}

/* What the store gives for a compliance page. */
export interface ComplianceRows {
	days: { day: number; check: string; verdict: string; n: number }[];
	held: { day: number; n: number }[];
	newest: { serial: number; check: string; verdict: string;
	    detail: string }[];
	spans: { check: string; first: number; last: number }[];
	progress: Progress;
}

const VERDICTS: Verdict[] = ["consistent", "inconsistent", "not checked"];

/* The store's rows, as one summary for each check, in CHECKS' order. */
export function summarise(rows: ComplianceRows, window: number[]):
    Compliance {
	const held = new Map(rows.held.map((h) => [h.day, h.n]));
	const checks = CHECKS.map((check) => {
		const counts = { "consistent": 0, "inconsistent": 0,
		    "not checked": 0 } as Record<Verdict, number>;
		const byDay = new Map<number, Record<string, number>>();
		for (const r of rows.days) {
			if (r.check !== check.id || !VERDICTS.includes(r.verdict as
			    Verdict))
				continue;
			counts[r.verdict as Verdict] += r.n;
			byDay.set(r.day, { ...byDay.get(r.day), [r.verdict]: r.n });
		}
		const days = window.map((day): Day => {
			const v = byDay.get(day) ?? {};
			const state: DayState = (v["inconsistent"] ?? 0) > 0 ?
			    "inconsistent" : (v["consistent"] ?? 0) > 0 ? "consistent" :
			    (v["not checked"] ?? 0) > 0 ? "not checked" :
			    (held.get(day) ?? 0) > 0 ? "waiting" : "none";
			return { day, state, n: held.get(day) ?? 0 };
		});
		const n = rows.newest.find((r) => r.check === check.id);
		const sp = rows.spans.find((r) => r.check === check.id);
		return { check, counts, days, newest: n === undefined ? null :
		    { serial: n.serial, verdict: n.verdict as Verdict,
		    detail: n.detail }, first: sp?.first ?? null,
		    last: sp?.last ?? null };
	});
	return { window, checks, progress: rows.progress };
}

/*
 * Events from a revision's results against the revision before's: a
 * check that finds something inconsistent where it did not before, and
 * one that is consistent again (Joe, 21 December 2026). A check that
 * stays inconsistent is no news, however long it lasts.
 */
export function complianceEvents(before: Result[], after: Result[]):
    Event[] {
	const was = new Map(before.map((r) => [r.check, r.verdict]));
	const out: Event[] = [];
	for (const c of CHECKS) {
		const r = after.find((x) => x.check === c.id);
		if (r === undefined)
			continue;
		const w = was.get(c.id);
		if (r.verdict === "inconsistent" && w !== "inconsistent")
			out.push({ tld: ".", kind: "compliance",
			    text: `The ${c.name} check found something inconsistent: ` +
			    `${r.detail}.`, short: `the ${c.name} check failing` });
		else if (r.verdict === "consistent" && w === "inconsistent")
			out.push({ tld: ".", kind: "compliance",
			    text: `The ${c.name} check is consistent again.`,
			    short: `the ${c.name} check passing again` });
	}
	return out;
}
