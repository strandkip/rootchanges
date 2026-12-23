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
 * Events: the changes in a revision worth telling people about
 * (decision 0012), worked out with its changes from the records
 * themselves. One event for each kind and TLD a revision touches, and
 * one for each of the root zone's own keys added, removed or revoked.
 * A revision whose only changes are the serial, signatures, NSEC or
 * TTLs has none.
 *
 * Each says what happened in a sentence, concise but conversational,
 * in an operator's terms, and in a short phrase for a title. They
 * never say "the apex changed": they say which key, which server,
 * which field (Joe, 21 December 2026).
 */

import { type Strength, strengthOf, strengthText } from "./strength.ts";
import { thousands } from "./summary.ts";

/* Every kind of event, as a list that notes check theirs against. */
export const KINDS = ["tld-added", "tld-removed", "ns", "glue", "signed",
    "unsigned", "ds-algorithm", "ds", "key-added", "key-removed",
    "key-revoked", "root-servers", "root-addresses", "soa", "zonemd",
    "compliance"] as const;

export type Kind = typeof KINDS[number];

export interface Event {
	tld: string;	/* without its final dot; "." for the root zone itself */
	kind: Kind;
	text: string;	/* a sentence */
	short: string;	/* a phrase, for a title */
}

/* A key of the root zone's own, as the diff sees it. */
export interface Key {
	tag: number;
	ksk: boolean;
	algorithm: string;	/* its name */
	name: string | null;	/* IANA's, such as KSK-2024, or null */
	strength: Strength;
}

/* A DS, as the diff sees it. */
export interface Ds {
	tag: number;
	algorithm: string;	/* its name */
	number: number;		/* its algorithm number */
	postQuantum: boolean;
}

/* "a", "a and b", "a, b and c" */
export function and(xs: string[]): string {
	return xs.length < 2 ? xs.join("") :
	    `${xs.slice(0, -1).join(", ")} and ${xs[xs.length - 1]}`;
}

const plural = (n: number, one: string, many = one + "s") =>
    `${thousands(n)} ${n === 1 ? one : many}`;

/* A TLD as people write it: .com; the root zone itself as itself. */
export function tldText(tld: string): string {
	return tld === "." ? "the root zone" : `.${tld}`;
}

/*
 * A sentence: a capital to start, unless it starts with a name, such as
 * a.root-servers.net, which keeps its case; one full stop to end.
 */
const sentence = (s: string) => (/^[^ ]*\./.test(s) ? s :
    s.charAt(0).toUpperCase() + s.slice(1)) + (s.endsWith(".") ? "" : ".");

/* ZONEMD's parameters, "scheme 1 hash 1", by their mnemonics. */
function zonemdText(p: string): string {
	const m = /^scheme ([0-9]+) hash ([0-9]+)$/.exec(p);
	if (m === null)
		return p;
	const scheme = m[1] === "1" ? "SIMPLE" : `scheme ${m[1]}`;
	const hash = m[2] === "1" ? "SHA384" : m[2] === "2" ? "SHA512" :
	    `hash algorithm ${m[2]}`;
	return `a ${scheme} ${hash} digest`;
}

const keyText = (k: Key) => k.name !== null ? `${k.name} (${k.tag})` :
    `${k.ksk ? "KSK" : "ZSK"} ${k.tag}`;

/* "added x and y, removed z" */
function addedRemoved(added: string[], removed: string[]): string {
	return and([added.length > 0 ? `${and(added)} added` : "",
	    removed.length > 0 ? `${and(removed)} removed` : ""]
	    .filter((x) => x !== ""));
}

/* DS algorithms by name, saying which are post-quantum (strength.ts). */
const algs = (ds: Ds[]) => [...new Set(ds.map((d) => d.postQuantum ?
    `${d.algorithm} (post-quantum)` : d.algorithm))];

/*
 * What the diff found, gathered as it walks the records; events() turns
 * it into events, in a fixed order: the root zone's own first, then
 * TLDs in the order given.
 */
/* How one host's addresses changed, in words. */
function moved(host: string, g: { added: string[]; removed: string[] }):
    string {
	return `${host} ` + (g.added.length === 1 && g.removed.length === 1 ?
	    `moved from ${g.removed[0]} to ${g.added[0]}` :
	    g.removed.length === 0 ? `gained ${and(g.added)}` :
	    g.added.length === 0 ? `lost ${and(g.removed)}` :
	    `gained ${and(g.added)} and lost ${and(g.removed)}`);
}

/* Hosts' address changes, in host order. */
function movedAll(m: Map<string, { added: string[]; removed: string[] }>):
    string {
	return [...m].sort(([a], [b]) => a < b ? -1 : 1).map(([host, g]) =>
	    moved(host, g)).join("; ");
}

export class Facts {
	born = new Map<string, { ns: string[]; ds: Ds[] }>();
	gone = new Set<string>();
	ns = new Map<string, { added: string[]; removed: string[] }>();
	/* By TLD, then by host. */
	glue = new Map<string, Map<string, { added: string[];
	    removed: string[] }>>();
	ds = new Map<string, { before: Ds[]; after: Ds[] }>();
	keys: { added: Key[]; removed: Key[]; revoked: Key[] } =
	    { added: [], removed: [], revoked: [] };
	rootNs = { added: [] as string[], removed: [] as string[] };
	soa: { field: string; from: string; to: string }[] = [];
	zonemd = { added: [] as string[], removed: [] as string[] };

	nsChange(tld: string, added: string[], removed: string[]): void {
		const n = this.ns.get(tld) ?? { added: [], removed: [] };
		n.added.push(...added);
		n.removed.push(...removed);
		this.ns.set(tld, n);
	}

	glueChange(tld: string, host: string, added: string[],
	    removed: string[]): void {
		const t = this.glue.get(tld) ?? new Map();
		const g = t.get(host) ?? { added: [], removed: [] };
		g.added.push(...added);
		g.removed.push(...removed);
		t.set(host, g);
		this.glue.set(tld, t);
	}

	events(order: string[]): Event[] {
		const out: Event[] = [];
		const root = (kind: Kind, text: string, short: string) =>
		    out.push({ tld: ".", kind, text: sentence(text), short });
		for (const k of this.keys.added)
			root("key-added", `a new ${k.ksk ? "KSK" : "ZSK"}, ` +
			    `${k.name !== null ? `${k.name}, key tag ${k.tag}` :
			    `key tag ${k.tag}`}, was published in the root zone: ` +
			    strengthText(k.algorithm, k.strength),
			    `a new ${k.ksk ? "KSK" : "ZSK"}`);
		/* A key named by its tag is described in full (Joe). */
		for (const k of this.keys.revoked)
			root("key-revoked", `${keyText(k)} was revoked: ` +
			    strengthText(k.algorithm, k.strength),
			    `${keyText(k)} revoked`);
		for (const k of this.keys.removed)
			root("key-removed", `${keyText(k)} was taken out of the ` +
			    `root zone: ${strengthText(k.algorithm, k.strength)}`,
			    `${keyText(k)} removed`);
		if (this.rootNs.added.length + this.rootNs.removed.length > 0)
			root("root-servers", "the root zone's own name servers " +
			    `changed: ${addedRemoved(this.rootNs.added,
			    this.rootNs.removed)}`, "the root servers changed");
		const rg = this.glue.get(".");
		if (rg !== undefined)
			root("root-addresses", movedAll(rg),
			    "a root server's address");
		for (const s of this.soa)
			root("soa", `the root zone's SOA ${s.field} went from ${s.from} ` +
			    `to ${s.to}`, `the SOA ${s.field}`);
		if (this.zonemd.added.length + this.zonemd.removed.length > 0)
			root("zonemd", `the root zone's ZONEMD changed: ` +
			    addedRemoved(this.zonemd.added.map(zonemdText),
			    this.zonemd.removed.map(zonemdText)), "ZONEMD changed");
		for (const tld of order) {
			if (tld === ".")
				continue;
			const t = tldText(tld);
			const add = (kind: Kind, text: string, short: string) =>
			    out.push({ tld, kind, text: sentence(text), short });
			const b = this.born.get(tld);
			if (b !== undefined) {
				add("tld-added", `${t} was added to the root zone, with ` +
				    `${plural(b.ns.length, "name server")}, ` +
				    (b.ds.length === 0 ? "unsigned" :
				    `signed with ${and(algs(b.ds))}`), `${t} added`);
				continue;
			}
			if (this.gone.has(tld)) {
				add("tld-removed", `${t} was removed from the root zone`,
				    `${t} removed`);
				continue;
			}
			const n = this.ns.get(tld);
			if (n !== undefined)
				add("ns", `${t}'s name servers changed: ` +
				    addedRemoved(n.added, n.removed),
				    `${t}'s name servers`);
			const g = this.glue.get(tld);
			if (g !== undefined)
				add("glue", `${t}'s glue changed: ${movedAll(g)}`,
				    `${t}'s glue`);
			const d = this.ds.get(tld);
			if (d === undefined)
				continue;
			const was = algs(d.before), now = algs(d.after);
			if (d.before.length === 0)
				add("signed", `${t} is now signed, with ${and(now)}`,
				    `${t} signed`);
			else if (d.after.length === 0)
				add("unsigned", `${t} is no longer signed: its DS ` +
				    "records were removed", `${t} unsigned`);
			else if (was.slice().sort().join() !== now.slice().sort().join())
				add("ds-algorithm", `${t}'s DS records are now for ` +
				    `${and(now)}, having been for ${and(was)}`,
				    `${t}'s DNSSEC algorithm`);
			else {
				const tags = (a: Ds[], b: Ds[]) => a.filter((x) =>
				    !b.some((y) => y.tag === x.tag)).map((x) =>
				    `key ${x.tag}`);
				const added = tags(d.after, d.before),
				    removed = tags(d.before, d.after);
				/* Keys named by tag are described; a DS gives only the
				   algorithm, so an RSA key's size is not known here. */
				const kinds = [...new Map(d.after.map((x) => [x.number,
				    strengthText(x.algorithm, strengthOf(x.number,
				    new Uint8Array()))])).values()];
				add("ds", `${t}'s DS records changed` +
				    (added.length + removed.length > 0 ?
				    `: ${addedRemoved(added, removed)}; ` +
				    `${added.length + removed.length === 1 ? "the key is" :
				    "the keys are"} ${and(kinds)}` : ""),
				    `${t}'s DS`);
			}
		}
		return out;
	}
}

/*
 * A revision's events in a phrase, for its title: the root zone's own
 * first, then TLDs added or removed, named while there are few, then
 * how many other delegations changed. "" if there are none.
 */
export function headlineText(events: Event[]): string {
	const parts: string[] = [];
	const own = events.filter((e) => e.tld === ".");
	/* Two keys published are "2 new ZSKs", never one "a new ZSK". */
	const counts = new Map<string, number>();
	for (const e of own.filter((e) => e.kind !== "soa"))
		counts.set(e.short, (counts.get(e.short) ?? 0) + 1);
	for (const [short, n] of counts)
		parts.push(n === 1 ? short :
		    short.replace(/^a new (\w+)$/, `${n} new $1s`));
	/* And the SOA's fields in one phrase: "the SOA refresh and retry". */
	const fields = own.filter((e) => e.kind === "soa").map((e) =>
	    e.short.replace(/^the SOA /, ""));
	if (fields.length > 0)
		parts.push(`the SOA ${and(fields)}`);
	for (const kind of ["tld-added", "tld-removed"] as const) {
		const l = events.filter((e) => e.kind === kind);
		if (l.length > 0 && l.length <= 3)
			parts.push(...l.map((e) => e.short));
		else if (l.length > 3)
			parts.push(`${thousands(l.length)} TLDs ${kind === "tld-added" ?
			    "added" : "removed"}`);
	}
	const other = new Set(events.filter((e) => e.tld !== "." &&
	    e.kind !== "tld-added" && e.kind !== "tld-removed").map((e) => e.tld));
	if (other.size === 1) {
		const tld = [...other][0];
		parts.push(...events.filter((e) => e.tld === tld).map((e) => e.short));
	} else if (other.size > 1)
		parts.push(`${plural(other.size, "delegation")} changed`);
	return and(parts);
}
