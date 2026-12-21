# 0014. Confidence is worked out from evidence kept with each copy, by a written rule

- **Status:** Accepted (Joe, 21 December 2026)
- **Recorded:** 21 December 2026
- **Replaces:** the confidence levels of 19 December 2026 (AGENTS.md),
  and the plan for levels 2 and 3 in decision 0008

## Decision

Each copy of a revision keeps the evidence for trusting it: what its
checks found (`checks`, `detail`, `zonemd`, `anchor`, `quarantined`),
its records (`content`, decision 0006), and where it came from
(`origin` and `data_source`, decision 0008). From those, and from the
other copies of its serial, a written rule works out its
**confidence**, from 1, the lowest, to 5, and how many **independent
copies** hold the same records (`agreeing`). Both are kept with the
copy, with the version of the rule that worked them out (`graded`).

The rule, version 2 (`src/confidence.ts`):

| Level | When |
| --- | --- |
| 5 | ZONEMD and DNSSEC check. More copies add nothing. |
| 4 | DNSSEC checks, there is no ZONEMD, and two or more independent copies agree. |
| 3 | DNSSEC checks in one copy; or there is nothing to check, and three or more independent copies agree. |
| 2 | There is nothing to check, and two independent copies agree. |
| 1 | One copy with nothing to check, or a copy that failed its checks. |

"Nothing to check" means no ZONEMD and no signatures a root trust
anchor vouches for, as in every revision from before the root zone was
signed in July 2010. A copy that failed its checks
is quarantined, counts for nothing, and vouches for nothing. The
records' best check vouches for every copy that holds them: a copy
that is not checked, holding the records a checked one holds, is
graded as the checked one.

Two copies holding the same records are **independent** when they are
in different collections, or in one collection but taken from
different data sources, such as two root servers. A copy whose data
source is `unknown` counts only as its collection's one: beside a known
data source in the same collection, it may have come from there, so it
adds nothing. Only copies from usable sources vouch for others
(decision 0005), so that what is shown never rests on what is not.

Version 1 was 5, 4 or 1 from the checks alone. When the rule changes,
its version goes up and every copy graded by an older one is graded
again, a batch of serials each scheduled run, newest first. A serial's
copies are graded again whenever one of them has its records worked
out, and, through a trigger, whenever a source holding it becomes
usable or stops being.

Each download, `/SERIAL.zone.gz` (decision 0010), gets a **sidecar**,
`/SERIAL.zone.gz.json`, for programs. It gives the file's SHA-256 and
size, the records' content digest and what it is the digest of, how
the file was made and what canonicalisation changes and leaves alone,
the confidence with its basis, the evidence behind it and the rule's
version and text, every copy holding those records (collection, data
source, when received, the SHA-256 and size of the bytes as received,
and their file where it is offered), how many other copies there are,
and the serial's compliance results (decision 0013). The comments that
head the file name it. The file's comments carry the confidence, so
the file's SHA-256 changes when that does; the records' digest does
not.

## Reason

Confidence was a measure of how far the cryptography vouched for a
copy, and its levels 2 and 3 were left empty. But the root zone's
history is mostly unsigned, and even a signed copy's signatures do not
cover delegations and glue, which are most of it. Before ZONEMD, what
vouches for those is independent copies that agree (Joe, 21 December
2026). So one signed copy, which the signatures vouch for in part, is
put level with three unsigned copies that agree; two signed copies
that agree are better than one; and, without signatures, one copy is
barely trusted, two that agree are better, and three better still.

Decision 0008 meant to put copies from several servers in one
collection below copies in several collections, since the first share
whatever mistakes their collector made. That would need more levels
than there are; the rule counts both as independent, and says which
copies they are, so a reader can weigh them.

Keeping the evidence and the rule apart means every level can be
explained, and a better rule can be applied to everything held without
fetching anything again. Kept as a column, the level stays cheap to
read for the coverage strip and the pages; the rule's version says
which rows are out of date.

The sidecar answers what a downloaded file is and why it should be
believed, in a form a program can check, without reading the site.
Signing it would let it be checked away from the site too; that needs
a key, and is left for later.
