# 0013. Each revision is checked against what governs the root zone, and every check cites its reference

- **Status:** Accepted (Joe, 21 December 2026)
- **Recorded:** 21 December 2026

## Decision

rootchanges gets a fourth kind of work beside the archive,
visualisations and events: **compliance**. Each check compares a
revision, or a run of revisions, with something that says what the
root zone should be, and **every check cites its reference**: an RFC
and section, a registry, or a published policy at a named revision.
Where nothing written says it, the reference is the practice the
archive itself shows, and the check says so: "observed practice, from
N revisions since YEAR".

A check gives one of three verdicts for a revision: **consistent**,
**inconsistent**, or **not checked**, with why (no reference in force
at the time, the data is not held, or, for a check against a TLD's own
records, the TLD publishes none). A limit is applied as its reference
writes it, the bound included: "no longer than 15 days" holds 15 days
to be consistent. An inconsistency is a finding,
not an accusation: the page says what was expected, what was seen and
the reference, and leaves the judgement to the reader. Inconsistencies
are also events (decision 0012), so they are told like everything
else: an event when a check starts finding something inconsistent,
and another when it is consistent again, comparing each revision with
the one before it. Each of the two is judged by the references in
force on its own date, so a pair either side of a reference's start
date can make an event; that is news too. The serial check is the
exception: each revision whose serial is inconsistent makes its own
event, since a serial going backwards is rare and every one is worth
telling (Joe, 21 December 2026).

Results are derived, like the rest of D1: worked out with each
revision's changes and replaced when it is worked out again. Back-filled
revisions are checked too, as history, against the references in force
at their time.

A page, `/compliance` with its text twin, lists each check with its
reference, how many revisions it covers, the newest verdict and every
inconsistency, newest first. It joins the archive theme (decision
0012), as the archive's own account of what it holds.

### The checks

In four groups, by what each compares against. The first two need no
new data; the others come as their sources are ingested.

**1. The root zone against the DNS's own rules**

| Check | Reference |
|---|---|
| The serial increases, in serial number arithmetic | RFC 1034 section 4.3.5; RFC 1982 |
| ZONEMD matches the zone, where there is one that can be verified; with none, or only the 2023 placeholder with a private hash, not checked | RFC 8976 section 4; RZERC003 |
| KSK signatures: every signature over the DNSKEY RRset verifies with one of its keys, and one with a key a root trust anchor names | RFC 4034 section 3; RFC 4035 section 5.3; the root trust anchors |
| ZSK signatures: every other signature verifies with one of the DNSKEY RRset's keys | RFC 4034 section 3; RFC 4035 section 5.3 |
| The NSEC chain: one NSEC at the apex and at each TLD, each pointing to the next name in canonical order, the last back to the apex, each listing exactly the types at its name | RFC 4034 sections 4 and 6.1; RFC 4035 section 2.3 |
| The root zone is delegation-only: beside the apex's own records (SOA, NS, DNSKEY, ZONEMD, NSEC and RRSIG), it holds only delegations (NS and DS at each TLD) and address records below a zone cut; an address under no delegation is orphan glue | observed practice; RFC 9499 section 7 and RFC 9471 for glue, zone cuts and delegations; SSAC SAC048 section 4.2 for orphan glue |
| Glue in use: every address record below a zone cut is glue, named by some NS record | RFC 9499 section 7; RFC 9471 |
| Every root server has at least one IPv4 and one IPv6 address, from serial 2016102001 | observed practice: all of them have since serial 2016102001, when the last gained IPv6 |
| Revisions appear at the usual cadence, about twice a day | observed practice |
| SOA timers and TTLs keep their usual values | observed practice |

**2. Against the IETF's algorithm requirements**

| Check | Reference |
|---|---|
| TLDs whose DS records use an algorithm or digest type the registry marks MUST NOT for signing, named and counted | IANA DNS Security Algorithm Numbers and Digest Algorithms registries, their columns as set by RFC 9904 |
| The root zone's KSKs, and apart from them its ZSKs, use algorithms that are neither MUST NOT nor NOT RECOMMENDED for signing | the same |

KSKs and ZSKs are checked apart, for their algorithms and for their
signatures, since different people manage them: IANA the KSK, and the
Root Zone Maintainer the ZSK (Joe, 21 December 2026). A KSK is a key
with the SEP flag (RFC 4034 section 2.1.1); the KSK's signatures are
those over the apex DNSKEY RRset. Signatures are checked to verify;
whether each was within its validity period on the revision's date is
group 3's check of RRSIG validity periods. A signature in an
algorithm the runtime cannot verify is named and not checked, never
counted as failing.

**3. Against published policy**

The DNSSEC Practice Statements are versioned, and IANA keeps every
revision, so each revision of the root zone is checked against the
DPS in force on its date. The figures below are quoted only to show
what can be checked, from the revisions named; the checks read them
from the DPS revision in force, not from this record. For example,
the Root Zone ZSK Operator DPS
v2.2 says that RRSIG validity is no longer than 15 days and never more
than 15 days ahead, that the ZSK is RSA with a modulus of at least
1,024 bits, signing SHA-256 hashes, and that it changes every calendar
quarter. The Root Zone KSK Operator DPS of October 2026 says that a
KSK is RSASHA256 with a 2,048-bit modulus or ECDSAP256SHA256 on P-256,
and that DNSKEY RRSIGs are valid for at most 21 days and never expire
more than 180 days ahead.

| Check | Reference |
|---|---|
| RRSIG validity periods | ZSK and KSK operators' DPS, revision in force |
| KSK and ZSK algorithms and sizes | the same |
| ZSK rollovers each quarter, with pre- and post-publication | ZSK operator's DPS, "Zone Signing Key Rollover" and "Signing Specification" (its quarterly cycles of about 90 days) |
| KSK rollovers: add hold-down before use, and a revoked key kept published long enough | RFC 5011 section 2.4.1 |
| The KSKs in the root zone against IANA's published trust anchors, within each anchor's validFrom and validUntil | root-anchors.xml, as RFC 9718 describes it, fetched and its S/MIME signature (root-anchors.p7s) checked against the ICANN CA (icannbundle.pem) as RFC 9718 describes; a file whose signature fails is kept but never cited |
| Each KSK's publication, first signing, revocation and removal against IANA's dates for it, and the current roll against its expected dates | IANA, "Trust Anchors and Rollovers": its rollover table and its table of every KSK |
| ZSKs against the key signing ceremonies that signed them, by quarter | IANA's ceremony pages, each with its date and objectives ("Sign the ZSK for 2027Q2") |
| The root servers' NS records and glue against the root hints | named.root, as InterNIC publishes it |
| Observed rollovers against the announced calendar | announcements, distilled as below |

IANA publishes the KSK calendar as tables (Joe, 21 December 2026):
the current roll's events with their expected dates, and every KSK
with its key tag and the dates it was generated, signed from and to,
revoked and removed. Those are parsed as they stand, and checked like
any other reference. Announcements that are only prose may be
distilled by a model run on Workers AI, into a table of entries, each with the
address it came from, the words it was read from, when it was read,
and who confirmed it and when (empty until a person does). Until an
entry is confirmed, its reference is that address and those words,
marked as read by a machine, and a revision that does not match it is
"worth a look", never inconsistent. Confirming or correcting an entry
works out again the revisions it covers, so that their verdicts
follow it.

**4. Against other sources of truth**

| Check | Reference |
|---|---|
| IANA's database: every TLD delegated is in IANA's root zone database, under any status, since retired TLDs stay listed; one missing from a version generated before the revision is not checked until a newer one arrives | IANA's root zone database, as its JSON at data.iana.org/TLD/v1/tlds.json, fetched daily (Joe, 21 December 2026) |
| Reserved names: no name the database lists as reserved (.example, .alt, .local and the rest) is delegated | the same; RFC 6761; IANA's Special-Use Domain Names registry |
| Each TLD's name servers against IANA's RDAP | RDAP at rdap.iana.org |
| Glue and the DNS: every glue address is one the DNS gives for its name server, in the lookups made for the revision just after it was fetched (since 21 December 2026, Joe), or, for a revision without them, in the first answered lookup within two days after it; addresses the DNS gives with no glue are only mentioned. The verdict rests on the name servers that were looked up, and the detail counts those that were not; with none looked up, it is not checked. Each lookup's answer is kept (Joe, 21 December 2026), and a revision worked out before its window closed is checked again once it has | IANA's technical requirements for name servers (consistency between glue and authoritative data); decision 0011's lookups |
| DS and NS changes against the TLDs' CDS, CDNSKEY and CSYNC, asked of each TLD's own name servers at most once a day and kept with when they were seen, as decision 0011 keeps addresses; a TLD that publishes none is not checked | RFC 7344, RFC 8078, RFC 7477 |
| Independent copies of a serial agree | decision 0006's content digests |

### References

- RFC 1034, RFC 1982, RFC 4033, RFC 4034, RFC 4035, RFC 5011, RFC 7344,
  RFC 7477, RFC 8078, RFC 8624, RFC 8976, RFC 9471, RFC 9499, RFC 9718,
  RFC 9904, RFC 9905: each at
  `https://www.rfc-editor.org/rfc/rfcN`, which does not change once
  published.
- IANA, DNS Security Algorithm Numbers and Digest Algorithms:
  https://www.iana.org/assignments/dns-sec-alg-numbers/ (each result
  records the registry's "last updated" date).
- Root Zone ZSK Operator DPS, by version:
  https://www.iana.org/dnssec/procedures/zsk-operator/ (v2.2 at
  `dps-zsk-operator-v2.2.pdf`).
- Root Zone KSK Operator DPS, by date:
  https://www.iana.org/dnssec/procedures/ksk-operator/ (October 2026 at
  `ksk-dps-20261007.html`).
- Trust anchors: https://data.iana.org/root-anchors/root-anchors.xml,
  with root-anchors.p7s and icannbundle.pem beside it.
- Rollovers and every KSK's dates: https://www.iana.org/dnssec/files.
- Key signing ceremonies: https://www.iana.org/dnssec/ceremonies/N,
  one page each.
- Root hints: https://www.internic.net/domain/named.root, which carries
  its own "last update" line and version.
- TLDs: https://data.iana.org/TLD/tlds-alpha-by-domain.txt, which
  carries its version, and RDAP at https://rdap.iana.org/.
- Delegations and glue: IANA's technical requirements for
  authoritative name servers,
  https://www.iana.org/help/nameserver-requirements; RZERC003, on
  ZONEMD, https://community.icann.org/x/wwDyF; SSAC's SAC048, section
  4.2, for orphan glue,
  https://www.icann.org/en/system/files/files/sac-048-en.pdf.

## Reason

The archive can already say what the root zone held at every revision,
and the events say what changed. Compliance says whether each change
was what the rules and the published practice lead one to expect,
which is the question an operator, a researcher or an auditor brings
(Joe, 21 December 2026). Citing a reference for every check keeps the
page honest about what it is measuring, and lets a reader check the
check; where the reference is only the archive's own history, saying
so keeps observed practice from being mistaken for a rule.

## Consequences

- A table of results, `compliance`, derived and rebuildable, and a
  page that reads it.
- References are data: each DPS revision, the trust anchors, the root
  hints and the TLD list are fetched and kept in R2 under
  `references/`, as received, with the date each was fetched and the
  date it says it took effect, and cited by revision, so that an old
  revision of the root zone is never held to a rule written after it.
  Like the archive, they are kept for ever (decision 0003): checks of
  old revisions depend on them, and the results cannot be rebuilt
  without them. AGENTS.md's account of what is precious names them
  once they exist.
- Groups 1 and 2 come first. Group 3 needs the DPS texts and their
  dates, and the calendar needs Workers AI; group 4 needs IANA's list
  and RDAP, and the CDS work.
- The events feed (decision 0012, step 3) waits until this is decided.
