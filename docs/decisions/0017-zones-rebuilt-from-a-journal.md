# 0017. Zones are rebuilt from saveroot's BIND journal, and never preferred to copies received whole

- **Status:** Accepted (Joe, 23 December 2026)
- **Recorded:** 23 December 2026
- **Adds to:** decisions 0007, 0008 and 0014

## Context

github.com/fanf2/saveroot's `journal/` holds a BIND 9 journal, in 15
gzipped pieces, of the changes to the root zone from serial 2005072701
to 2014030500, as a secondary server received them by IXFR: 3,563
changes, with no discontinuity. A journal holds changes, not zones,
so to be any use it has to be applied to a full copy of the zone it
starts from. IANA's corpus (github.com/kjd/root-zone-history) has
that copy, 2005072701, and the journal can be applied from it.

The journal reaches no serial that IANA's corpus lacks: its server
missed 2,401 serials of that span that the corpus has, since IXFR
condenses changes made between two transfers. What it gives is a
second copy, from another distribution, of the serials it reaches.
In the first rebuild, of 3,562 zones, 2,858 had the same records as
IANA's copies of the same serials, and 704 did not:

- from April to November 2006, the address and TTL of one name
  server's glue under mil, and TTLs of mil's NS records and of a
  TXT record;
- from July 2007 to March 2010, the TTLs of root-servers.net's
  addresses and of arpa's NS records;
- from 15 April to 14 July 2010, signatures: the journal's copies are
  signed with the deliberately unvalidatable root zone (DURZ) of the
  root's signing roll-out, and IANA's are not.

So the two can disagree for real reasons, and which copy a serial's
diffs and pictures are worked from must not change with the order
copies happen to be filed in.

## Decision

- The journal's pieces are kept in R2 as received, under
  `journals/saveroot-journal/COMMIT/`, and a GitHub Action, not the
  Worker, rebuilds a zone from them for each serial the journal
  reaches (`tools/journal.ts`, run by `tools/import`). Every zone is
  stored in full, through the inbox, as `saveroot-journal`'s copy,
  dated by its serial as IANA's corpus is, with an unknown data
  source.
- The rebuild starts from IANA's copy of the journal's first serial.
  Each change must start from the serial the zone is at, and every
  record it deletes must be in the zone; TTLs are not compared, since
  BIND names a deletion without one. Where either fails, the chain is
  broken: nothing more is written until a serial the journal reaches
  that IANA's corpus holds in full, and the chain starts again from
  that copy. Breaks go to the Action's log. The first rebuild had one,
  at change 523, from 2006110601 to 2006110701, which deletes an
  address of one of mil's name servers that IANA's copy of 2006110601
  does not have.
- No zone is written for a serial the chain starts from: it would be
  IANA's copy again, not a second one. So a rebuilt copy is
  independent of every copy of its own serial, and agrees or not with
  them as any other collection's would (decision 0014).
- Each rebuilt copy's sidecar names the full copy it was rebuilt from,
  with its SHA-256, and which of the journal's changes were applied,
  so that anyone can rebuild it again.
- A source whose copies are rebuilt is marked so (`sources.rebuilt`).
  A rebuilt copy is worked from only when no copy received whole that
  is as well checked is held: in the `preferred` view, rebuilt copies
  rank after received ones, straight after checks.
- The collection is usable from the start, so that its copies count
  as agreement, and nothing derived from it is offered for download
  (`derived` is 0), as for saveroot's git history, until its terms are
  known. It is credited to the repository, as saveroot is.
- A rebuilt copy is never offered as received, like every copy that is
  not our own fetch (decision 0010).

## Consequences

- From July 2010, where the two agree, a rebuilt copy is a second,
  independent copy, which can raise a serial's confidence from 3 to 4.
  Before the root zone was signed, an agreeing copy raises it from 1
  to 2.
- The DURZ copies are signed, but no signature can be checked against
  the root's trust anchors, so the Worker quarantines them, as it does
  any signed copy that fails its checks. They are held, not shown.
- Where the two disagree, IANA's copy is worked from, and the
  disagreement shows as copies that do not agree.
