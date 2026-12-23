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

import { ROOT_ANCHORS, signatureReport, type SignerReport,
    type TrustAnchor } from "./dnssec.ts";
import { type Name, compareNames, lower, nameText } from "./name.ts";
import { rdataText } from "./present.ts";
import { algorithmName, digestName } from "./registry.ts";
import { type RR } from "./zone.ts";
import { checkZonemd } from "./zonemd.ts";
import { type TldDb } from "./ianadb.ts";
import { addressText } from "./nameservers.ts";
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

/*
 * Who is responsible for what a check looks at (Joe, 23 December 2026,
 * decision 0016), so that no one reads one TLD's inconsistency as the
 * IANA functions operator's or the Root Zone Maintainer's.
 */
export interface Party {
	id: "iana" | "rzm" | "rso" | "tld";
	name: string;		/* as a heading */
	short: string;		/* in a table */
	data: string;		/* "whose data", in a sentence */
	about: string;
}

export const PARTIES: Party[] = [
	{ id: "iana", name: "The IANA functions operator", short: "IANA",
	    data: "IANA's data",
	    about: "PTI, an affiliate of ICANN, performs the IANA functions: " +
	    "it keeps the root zone database, processes TLD managers' " +
	    "requests for changes, and manages the root zone's KSK." },
	{ id: "rzm", name: "The Root Zone Maintainer",
	    short: "Root Zone Maintainer",
	    data: "the Root Zone Maintainer's data",
	    about: "Verisign builds the root zone from IANA's database, signs " +
	    "it with the ZSK, adds its ZONEMD record and publishes it to the " +
	    "root servers." },
	{ id: "rso", name: "The root server operators",
	    short: "root server operators",
	    data: "the root server operators' data",
	    about: "Twelve organisations run the thirteen root servers. The " +
	    "addresses the root zone gives for them are theirs." },
	{ id: "tld", name: "TLD managers", short: "TLD managers",
	    data: "a TLD manager's data",
	    about: "Each TLD's manager chooses its name servers, their glue " +
	    "and its DS records, and the root zone publishes what it asks " +
	    "for. An inconsistency here is in one TLD's own data, not in how " +
	    "the root zone is run." },
];

export interface Check {
	id: string;
	name: string;		/* short, lower case unless a proper noun */
	group: number;		/* decision 0013's groups */
	party: Party["id"];	/* whose data it looks at */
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

const IANA_DB: Reference = { text: "IANA, Root Zone Database, as " +
    "published in JSON at data.iana.org/TLD/v1/tlds.json",
    url: "https://www.iana.org/domains/root/db" };

/*
 * How long after a revision a lookup of its name servers still speaks
 * for it: they are looked up once a day (decision 0011), so two days
 * leaves room for a late run.
 */
export const LOOKUP_WINDOW = 2 * 86_400_000;

const GLUE_TERMS: Reference = { text: "RFC 9499, section 7 (glue, zone " +
    "cut, delegation)",
    url: "https://www.rfc-editor.org/rfc/rfc9499#section-7" };

export const CHECKS: Check[] = [
	{ id: "serial", name: "serial", group: 1, party: "rzm",
	    title: "The serial increases, in serial number arithmetic",
	    references: [rfc(1034, "4.3.5"), rfc(1982)] },
	{ id: "delegation-only", name: "delegation-only", group: 1, party: "rzm",
	    title: "The root zone is delegation-only: beside its apex's own " +
	    "records (SOA, NS, DNSKEY, ZONEMD, NSEC and RRSIG) it holds only " +
	    "delegations (NS, DS, NSEC and RRSIG at each TLD) and address " +
	    "records below a zone cut; an address under no delegation is " +
	    "orphan glue",
	    references: [{ text: "observed practice: no published list of " +
	    "the types allowed in the root zone was found", url: "" },
	    GLUE_TERMS, rfc(9471),
	    { text: "SSAC, SAC048, section 4.2 (orphan glue)",
	    url: "https://www.icann.org/en/system/files/files/sac-048-en.pdf" },
	    { text: "IANA, Technical requirements for authoritative name " +
	    "servers (delegations: NS, DS and glue)",
	    url: "https://www.iana.org/help/nameserver-requirements" },
	    { text: "RZERC003, Adding Zone Data Protections to the Root " +
	    "Zone (ZONEMD at the apex)",
	    url: "https://community.icann.org/x/wwDyF" }] },
	{ id: "glue-in-use", name: "glue in use", group: 1, party: "rzm",
	    title: "Every address record below a zone cut is glue: some NS " +
	    "record names it",
	    references: [GLUE_TERMS, rfc(9471)] },
	{ id: "root-server-addresses", name: "root server addresses",
	    group: 1, party: "rso",
	    title: "Every name server for the root zone has at least one IPv4 " +
	    "address and at least one IPv6 address in it",
	    references: [{ text: "observed practice: every root server has " +
	    "had both since serial 2016102001, 20 October 2016", url: "" }] },
	{ id: "zonemd", name: "ZONEMD", group: 1, party: "rzm",
	    title: "The zone's ZONEMD digest matches the zone",
	    references: [rfc(8976, "4"),
	    { text: "RZERC003, Adding Zone Data Protections to the Root Zone",
	    url: "https://community.icann.org/x/wwDyF" }] },
	{ id: "ksk-signatures", name: "KSK signatures", group: 1, party: "iana",
	    title: "Every signature over the root zone's DNSKEY RRset verifies " +
	    "with one of its keys, and one with a key a root trust anchor names",
	    references: [rfc(4035, "5.3"), rfc(4034, "3"),
	    { text: "IANA, root zone trust anchors",
	    url: "https://data.iana.org/root-anchors/" }] },
	{ id: "zsk-signatures", name: "ZSK signatures", group: 1, party: "rzm",
	    title: "Every other signature in the root zone verifies with one " +
	    "of its keys",
	    references: [rfc(4035, "5.3"), rfc(4034, "3")] },
	{ id: "nsec", name: "NSEC chain", group: 1, party: "rzm",
	    title: "The NSEC records form one complete chain through every " +
	    "name in the zone, in canonical order, each listing exactly the " +
	    "types at its name",
	    references: [rfc(4034, "4"), rfc(4034, "6.1"), rfc(4035, "2.3")] },
	{ id: "ds-algorithm", name: "DS algorithms", group: 2, party: "tld",
	    title: "No TLD's DS records are for an algorithm that must not be " +
	    "used for signing",
	    references: [rfc(8624, "3.1"), ALG_REGISTRY] },
	{ id: "ds-digest", name: "DS digests", group: 2, party: "tld",
	    title: "No TLD's DS records use a digest type that must not be " +
	    "used for delegation",
	    references: [rfc(8624, "3.3"), DIGEST_REGISTRY] },
	{ id: "ksk-algorithm", name: "KSK algorithms", group: 2, party: "iana",
	    title: "The root zone's KSKs use algorithms that are neither " +
	    "MUST NOT nor NOT RECOMMENDED for signing",
	    references: [rfc(8624, "3.1"), ALG_REGISTRY] },
	{ id: "zsk-algorithm", name: "ZSK algorithms", group: 2, party: "rzm",
	    title: "The root zone's ZSKs use algorithms that are neither " +
	    "MUST NOT nor NOT RECOMMENDED for signing",
	    references: [rfc(8624, "3.1"), ALG_REGISTRY] },
	{ id: "glue-dns", name: "glue and the DNS", group: 4, party: "tld",
	    title: "Every glue address is one the DNS gives for its name " +
	    "server, looked up for the revision just after it was fetched, " +
	    "or, for one from before such lookups, in the first lookup " +
	    "within two days after it",
	    references: [{ text: "IANA, Technical requirements for " +
	    "authoritative name servers (consistency between glue and " +
	    "authoritative data)",
	    url: "https://www.iana.org/help/nameserver-requirements" },
	    GLUE_TERMS] },
	{ id: "iana-db", name: "IANA's database", group: 4, party: "iana",
	    title: "Every TLD delegated is in IANA's root zone database, " +
	    "under any status: retired TLDs stay listed there",
	    references: [IANA_DB] },
	{ id: "reserved-names", name: "reserved names", group: 4, party: "iana",
	    title: "No name that IANA's root zone database lists as reserved " +
	    "is delegated",
	    references: [IANA_DB, rfc(6761),
	    { text: "IANA, Special-Use Domain Names",
	    url: "https://www.iana.org/assignments/special-use-domain-names/" }] },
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
 * no NS record names is not glue: delegation-only allows it, and the
 * glue-in-use check finds it (Joe, 21 December 2026). An address under
 * no cut is the root zone's own data: orphan glue, as SAC048 section
 * 4.2 has it, "when the delegation point NS record referencing it is
 * removed".
 */
function delegationOnly(rrs: RR[]): Result[] {
	const delegated = new Set(rrs.filter((r) => r.type === NS &&
	    r.owner.length === 1).map(owner));
	const targets = new Set(rrs.filter((r) => r.type === NS)
	    .map((r) => rdataText(NS, r.rdata).toLowerCase()));
	const bad: string[] = [], orphans: string[] = [], uncut: string[] = [],
	    unnamed: string[] = [];
	let glue = 0;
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
			else
				glue++;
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
	return [found.length === 0 ? { check: "delegation-only",
	    verdict: "consistent", detail: "" } : { check: "delegation-only",
	    verdict: "inconsistent", detail: found.join("; ") },
	    unnamed.length === 0 ? { check: "glue-in-use",
	    verdict: "consistent", detail: `all ${glue} address records ` +
	    "below a zone cut are named by an NS record" } :
	    { check: "glue-in-use", verdict: "inconsistent", detail:
	    "addresses below a zone cut that no NS record names, so not " +
	    `glue: ${examples(unnamed)}` }];
}

/*
 * The first revision in which every root server had both kinds of
 * address, when G gained IPv6. Root zone serials are dates, so this
 * goes by the serial: the revision before it came out the same day.
 */
const DUAL_STACK = 2016102001;

function rootServerAddresses(serial: number, rrs: RR[]): Result {
	const id = "root-server-addresses";
	if (serial < DUAL_STACK)
		return { check: id, verdict: "not checked", detail: "before " +
		    "serial 2016102001, when the last root server gained an " +
		    "IPv6 address" };
	const names = [...new Set(rrs.filter((r) => r.type === NS &&
	    r.owner.length === 0).map((r) => rdataText(NS, r.rdata)
	    .toLowerCase()))];
	const has = (n: string, t: number) => rrs.some((r) => r.type === t &&
	    owner(r) === n);
	const lacking = names.flatMap((n) => [...(has(n, A) ? [] :
	    [`${n} A`]), ...(has(n, AAAA) ? [] : [`${n} AAAA`])]);
	return lacking.length === 0 ? { check: id, verdict: "consistent",
	    detail: `all ${names.length} name servers have both v4 and v6 ` +
	    "addresses published" } : { check: id,
	    verdict: "inconsistent", detail: `missing: ${examples(lacking)}` };
}

async function zonemd(rrs: RR[]): Promise<Result> {
	const z = await checkZonemd(rrs, []);
	if (z.ok)
		return { check: "zonemd", verdict: "consistent", detail: z.detail };
	/*
	 * With no ZONEMD, or none that can be verified, such as the
	 * placeholder with a private hash of September to December 2023,
	 * there is nothing to hold the zone to.
	 */
	if (z.unsupported === true || z.none === true)
		return { check: "zonemd", verdict: "not checked",
		    detail: z.unsupported === true ? "no ZONEMD that can be " +
		    "verified: none with the SIMPLE scheme and a known hash" :
		    "the root zone had no ZONEMD" };
	return { check: "zonemd", verdict: "inconsistent", detail: z.detail };
}

function signers(id: string, r: SignerReport, what: [string, string],
    extra: string[]): Result {
	const ok = r.total - r.unverifiable.length;
	const also = r.unverifiable.length === 0 ? "" : "; signatures in " +
	    `${[...new Set(r.unverifiable)].join(", ")} cannot be verified ` +
	    "here, so are not checked";
	const found = [...extra, ...(r.bad.length === 0 ? [] :
	    [`${r.bad.length} that ${r.bad.length === 1 ? "does" : "do"} not ` +
	    `verify: ${examples(r.bad)}`])];
	if (found.length > 0)
		return { check: id, verdict: "inconsistent",
		    detail: found.join("; ") + also };
	if (ok === 0)
		return { check: id, verdict: "not checked", detail: r.total === 0 ?
		    `no ${what[1]}` : `none of the ${what[1]} can be verified here` };
	return { check: id, verdict: "consistent", detail: ok === 1 ?
	    `the one ${what[0]} verifies${also}` :
	    `all ${ok} ${what[1]} verify${also}` };
}

async function signatures(rrs: RR[], anchors: TrustAnchor[]):
    Promise<Result[]> {
	if (!rrs.some((r) => r.type === RRSIG))
		return ["ksk-signatures", "zsk-signatures"].map((check) => ({
		    check, verdict: "not checked", detail: "the root zone was not " +
		    "signed" }));
	const s = await signatureReport(rrs, [], anchors);
	const unanchored = s.ksk.total > s.ksk.unverifiable.length &&
	    !s.anchored ? ["none verifies with a key a root trust anchor " +
	    "names"] : [];
	return [signers("ksk-signatures", s.ksk, ["signature over the " +
	    "DNSKEY RRset", "signatures over the DNSKEY RRset"], unanchored),
	    signers("zsk-signatures", s.zsk, ["other signature",
	    "other signatures"], [])];
}

/* An NSEC record's next name, lowercased, and the types its bitmap lists. */
function parseNsec(w: Uint8Array): { next: Name, types: number[] } | null {
	const next: Name = [];
	let p = 0;
	for (;;) {
		if (p >= w.length)
			return null;
		const len = w[p];
		if (len === 0)
			break;
		if (len > 63 || p + 1 + len > w.length)
			return null;
		next.push(w.subarray(p + 1, p + 1 + len));
		p += 1 + len;
	}
	p++;
	const types: number[] = [];
	while (p < w.length) {
		if (p + 2 > w.length)
			return null;
		const win = w[p], len = w[p + 1];
		if (len === 0 || len > 32 || p + 2 + len > w.length)
			return null;
		for (let i = 0; i < len; i++)
			for (let b = 0; b < 8; b++)
				if (w[p + 2 + i] & (0x80 >> b))
					types.push(win * 256 + i * 8 + b);
		p += 2 + len;
	}
	return { next: lower(next.reverse()), types };
}

/*
 * The names that NSEC covers are the apex and the TLDs with records:
 * the names below a cut, glue, are not authoritative and have none
 * (RFC 4035 section 2.3). Each must have one NSEC, pointing to the next
 * in canonical order, the last back to the apex, and listing exactly
 * the types at its name, NSEC and RRSIG included.
 */
function nsecChain(rrs: RR[]): Result {
	const id = "nsec";
	if (!rrs.some((r) => r.type === NSEC))
		return { check: id, verdict: "not checked", detail: "the root " +
		    "zone has no NSEC records" };
	const byName = new Map<string, { name: Name, types: Set<number>,
	    nsec: Uint8Array[] }>();
	for (const r of rrs) {
		if (r.owner.length > 1)
			continue;
		const k = owner(r);
		const e = byName.get(k) ?? { name: r.owner, types: new Set(),
		    nsec: [] };
		e.types.add(r.type);
		if (r.type === NSEC)
			e.nsec.push(r.rdata);
		byName.set(k, e);
	}
	const names = [...byName.values()].sort((a, b) =>
	    compareNames(a.name, b.name));
	const missing: string[] = [], wrong: string[] = [],
	    bitmap: string[] = [];
	names.forEach((e, i) => {
		const o = nameText(e.name);
		if (e.nsec.length !== 1) {
			(e.nsec.length === 0 ? missing : wrong).push(o);
			return;
		}
		const n = parseNsec(e.nsec[0]);
		const want = names[(i + 1) % names.length].name;
		if (n === null || compareNames(n.next, want) !== 0) {
			wrong.push(o);
			return;
		}
		const listed = [...new Set(n.types)].sort((a, b) => a - b);
		const held = [...e.types].sort((a, b) => a - b);
		if (listed.join() !== held.join())
			bitmap.push(o);
	});
	const found = [...(missing.length === 0 ? [] : ["names with no " +
	    `NSEC: ${examples(missing)}`]),
	    ...(wrong.length === 0 ? [] : ["NSEC records that do not point " +
	    `to the next name: ${examples(wrong)}`]),
	    ...(bitmap.length === 0 ? [] : ["NSEC records whose types are " +
	    `not those at their name: ${examples(bitmap)}`])];
	return found.length === 0 ? { check: id, verdict: "consistent",
	    detail: `${names.length} names, one chain` } : { check: id,
	    verdict: "inconsistent", detail: found.join("; ") };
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
 * Each glue name server's addresses against the first lookup of it in
 * the DNS after the revision (decision 0011's lookups, through a
 * resolver). A glue address the DNS does not give is inconsistent, as
 * IANA's requirements have it; an address the DNS gives with no glue
 * for it is only mentioned, since glue need not list every address.
 * The verdict rests on the name servers looked up; the detail counts
 * the rest, and with none looked up it is not checked (decision 0013).
 */
function glueDns(rrs: RR[], lookups: Map<string, string[]> | null):
    Result {
	const id = "glue-dns";
	const delegated = new Set(rrs.filter((r) => r.type === NS &&
	    r.owner.length === 1).map(owner));
	const targets = new Set(rrs.filter((r) => r.type === NS)
	    .map((r) => rdataText(NS, r.rdata).toLowerCase()));
	const glue = new Map<string, Set<string>>();
	for (const r of rrs) {
		const o = owner(r);
		if ((r.type === A && r.rdata.length === 4 || r.type === AAAA &&
		    r.rdata.length === 16) && r.owner.length > 1 &&
		    delegated.has(nameText(r.owner.slice(-1))) && targets.has(o)) {
			const n = o.replace(/\.$/, "");
			const s = glue.get(n) ?? new Set<string>();
			s.add(addressText(r.rdata));
			glue.set(n, s);
		}
	}
	if (glue.size === 0)
		return { check: id, verdict: "not checked", detail: "no glue" };
	const asked = [...glue].filter(([n]) => lookups?.has(n));
	if (asked.length === 0)
		return { check: id, verdict: "not checked", detail: "no answered " +
		    "lookup of its name servers, made for it or within two days " +
		    "after it" };
	const wrong: string[] = [], extra: string[] = [];
	for (const [n, addresses] of asked) {
		const dns = new Set(lookups!.get(n));
		for (const a of addresses)
			if (!dns.has(a))
				wrong.push(`${n}. ${a}`);
		for (const a of dns)
			if (!addresses.has(a))
				extra.push(`${n}. ${a}`);
	}
	const unasked = glue.size - asked.length;
	const notes = [...(extra.length === 0 ? [] : ["addresses the DNS " +
	    `gives with no glue for them: ${examples(extra)}`]),
	    ...(unasked === 0 ? [] : [`${unasked} name server` +
	    `${unasked === 1 ? " was" : "s were"} not looked up, so not ` +
	    "checked"])];
	return wrong.length === 0 ? { check: id, verdict: "consistent",
	    detail: [`the glue for all ${asked.length} name servers looked ` +
	    "up is in the DNS", ...notes].join("; ") } : { check: id,
	    verdict: "inconsistent", detail: ["glue the DNS does not give: " +
	    examples(wrong), ...notes].join("; ") };
}

const day = (ms: number) => new Date(ms).toISOString().slice(0, 10);

/*
 * The delegated TLDs against IANA's root zone database, as last
 * fetched. It keeps retired TLDs, so its newest version serves for the
 * past as well. A TLD it lacks is inconsistent only if the database
 * was generated after the revision: one delegated since may simply not
 * be in it yet, and is not checked until a newer version arrives, when
 * the revisions since the last are checked again.
 */
function ianaChecks(at: number, rrs: RR[], db: TldDb | null): Result[] {
	if (db === null)
		return ["iana-db", "reserved-names"].map((check) => ({ check,
		    verdict: "not checked", detail: "IANA's root zone database " +
		    "has not been fetched yet" }));
	const status = new Map(db.tlds.map((t) => [t.name, t.status]));
	const tlds = [...new Set(rrs.filter((r) => r.type === NS &&
	    r.owner.length === 1).map((r) => owner(r).replace(/\.$/, "")))];
	const missing = tlds.filter((t) => !status.has(t)).map((t) => `.${t}`);
	const reserved = tlds.filter((t) => status.get(t) === "reserved")
	    .map((t) => `.${t}`);
	const nReserved = db.tlds.filter((t) => t.status === "reserved").length;
	const as = `IANA's root zone database as generated on ${day(db.generated)}`;
	return [missing.length === 0 ? { check: "iana-db",
	    verdict: "consistent", detail: `all ${tlds.length} delegated TLDs ` +
	    `are in ${as}` } : db.generated < at ? { check: "iana-db",
	    verdict: "not checked", detail: `not in ${as}, which is older ` +
	    `than this revision: ${examples(missing)}` } : { check: "iana-db",
	    verdict: "inconsistent", detail: `delegated but not in ${as}: ` +
	    examples(missing) },
	    reserved.length === 0 ? { check: "reserved-names",
	    verdict: "consistent", detail: `none of the ${nReserved} names ` +
	    `reserved in ${as} is delegated` } : { check: "reserved-names",
	    verdict: "inconsistent", detail: `delegated, though reserved in ` +
	    `${as}: ${examples(reserved)}` }];
}

/*
 * A revision's results. at is the revision's date, which decides the
 * references in force; previous is the serial before it in the
 * archive, or null.
 */
export async function checkRevision(serial: number, previous: number | null,
    at: number, rrs: RR[], { anchors = ROOT_ANCHORS, db = null,
    lookups = null }:
    { anchors?: TrustAnchor[], db?: TldDb | null,
    lookups?: Map<string, string[]> | null } = {}):
    Promise<Result[]> {
	const out: Result[] = [];
	out.push(previous === null ? { check: "serial", verdict: "not checked",
	    detail: "the first revision in the archive" } :
	    serialAfter(previous, serial) ? { check: "serial",
	    verdict: "consistent", detail: `after ${previous}` } :
	    { check: "serial", verdict: "inconsistent",
	    detail: `not after ${previous}, the revision before it` });
	out.push(...delegationOnly(rrs), rootServerAddresses(serial, rrs),
	    await zonemd(rrs), ...await signatures(rrs, anchors),
	    nsecChain(rrs));
	out.push(levelCheck("ds-algorithm", at, dsBy(rrs, 2), (l) => l.signing,
	    algorithmName, ["MUST NOT"], "TLD"));
	out.push(levelCheck("ds-digest", at, dsBy(rrs, 3), (l) => l.delegation,
	    digestName, ["MUST NOT"], "TLD"));
	/* KSKs have the SEP flag (RFC 4034 section 2.1.1); ZSKs do not. */
	for (const [id, sep, what] of [["ksk-algorithm", 1, "KSK"],
	    ["zsk-algorithm", 0, "ZSK"]] as const) {
		const keys = new Map<number, Set<string>>();
		for (const r of rrs)
			if (r.type === DNSKEY && r.owner.length === 0 &&
			    r.rdata.length > 3 && (r.rdata[1] & 1) === sep) {
				const s = keys.get(r.rdata[3]) ?? new Set<string>();
				s.add("the root zone");
				keys.set(r.rdata[3], s);
			}
		out.push(keys.size === 0 ? { check: id, verdict: "not checked",
		    detail: `the root zone had no ${what}` } :
		    levelCheck(id, at, keys, (l) => l.signing, algorithmName,
		    ["MUST NOT", "NOT RECOMMENDED"], ""));
	}
	out.push(glueDns(rrs, lookups), ...ianaChecks(at, rrs, db));
	return out;
}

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

/* The n days, YYYYMMDD, that end with a date, oldest first. */
export function daysTo(date: number, n: number): number[] {
	const end = Date.UTC(Math.floor(date / 10000),
	    Math.floor(date / 100) % 100 - 1, date % 100);
	const out: number[] = [];
	for (let i = n - 1; i >= 0; i--) {
		const d = new Date(end - i * 86_400_000);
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
			    text: `The ${c.name} check found something inconsistent ` +
			    `in ${PARTIES.find((p) => p.id === c.party)?.data}: ` +
			    `${r.detail}.`, short: `the ${c.name} check failing` });
		else if (r.verdict === "consistent" && w === "inconsistent")
			out.push({ tld: ".", kind: "compliance",
			    text: `The ${c.name} check is consistent again.`,
			    short: `the ${c.name} check passing again` });
	}
	return out;
}
