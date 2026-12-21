# 0013. Each revision is checked against what governs the root zone, and every check cites its reference

- **Status:** Proposed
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
at the time, or the data is not held). An inconsistency is a finding,
not an accusation: the page says what was expected, what was seen and
the reference, and leaves the judgement to the reader. Inconsistencies
are also events (decision 0012), so they are told like everything
else.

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
| ZONEMD verifies, where present | RFC 8976 |
| DNSSEC verifies against the trust anchor | RFC 4033, 4034, 4035 |
| The root zone is delegation-only: beside the apex's own records (SOA, NS, DNSKEY, ZONEMD, NSEC and RRSIG), it holds only delegations (NS and DS at each TLD) and the glue they need | observed practice |
| Revisions appear at the usual cadence, about twice a day | observed practice |
| SOA timers and TTLs keep their usual values | observed practice |

**2. Against the IETF's algorithm requirements**

| Check | Reference |
|---|---|
| TLDs whose DS records use an algorithm or digest type the registry marks MUST NOT for signing, named and counted | IANA DNS Security Algorithm Numbers and Digest Algorithms registries, their columns as set by RFC 9904 |
| The root zone's own keys use algorithms the registry recommends | the same |

**3. Against published policy**

The DNSSEC Practice Statements are versioned, and IANA keeps every
revision, so each revision of the root zone is checked against the
DPS in force on its date. For example, the Root Zone ZSK Operator DPS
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
| ZSK rollovers each quarter, with pre- and post-publication | ZSK operator's DPS; KSK operator's DPS (the quarterly cycle) |
| KSK rollovers: add hold-down before use, and a revoked key kept published long enough | RFC 5011 section 2.4.1 |
| The KSKs in the root zone against IANA's published trust anchors | root-anchors.xml, as RFC 9718 describes it |
| The root servers' NS records and glue against the root hints | named.root, as InterNIC publishes it |
| Observed rollovers against the announced calendar | announcements, distilled as below |

The calendar of planned rollovers is not published in one
machine-readable place. It may be distilled from public announcements
by a model run on Workers AI. Each entry keeps the address and the
words it came from, and is marked as read by a machine; a revision
that does not match an entry is "worth a look", never inconsistent,
until the entry has been confirmed by a person.

**4. Against other sources of truth**

| Check | Reference |
|---|---|
| The TLDs delegated against IANA's list | tlds-alpha-by-domain.txt; RDAP at rdap.iana.org |
| Each TLD's name servers against IANA's RDAP | RDAP at rdap.iana.org |
| Glue against what the DNS answers | decision 0011's records |
| DS and NS changes against the TLDs' CDS, CDNSKEY and CSYNC | RFC 7344, RFC 8078, RFC 7477 |
| Independent copies of a serial agree | decision 0006's content digests |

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
  hints and the TLD list are fetched, kept with their dates, and
  cited by revision, so that an old revision of the root zone is
  never held to a rule written after it.
- Groups 1 and 2 come first. Group 3 needs the DPS texts and their
  dates, and the calendar needs Workers AI; group 4 needs IANA's list
  and RDAP, and the CDS work.
- The events feed (decision 0012, step 3) waits until this is decided.
