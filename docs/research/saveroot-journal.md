# saveroot's BIND journal, rebuilt and compared with IANA's corpus

- **Looked at:** 23 December 2026
- **State:** parked (Joe, 23 December 2026), until there are more
  copies of the root zone from 2005 to 2010, from other distributions,
  and more is known of how the server that wrote the journal was fed.

## What was looked at

github.com/fanf2/saveroot's `journal/` holds a BIND 9 journal, in 15
gzipped pieces, `root.jnl.gz.00` to `14`. Put together with
`cat journal/root.jnl.gz.* | zcat -d > root.jnl`, it is 185,094,920 bytes, SHA-256
`135f0f421fee598ed4e7e61018be85ee90c1423499d3f13bd0b1cfa8b97a738d`:
the first format ("BIND LOG V9"), 3,563 changes from serial 2005072701
to 2014030500, with no discontinuity, as a secondary server received
them by IXFR. saveroot's README thanks the person who gave it.

A journal holds changes, not zones, so each zone was rebuilt by
applying the changes in turn to IANA's copy of 2005072701, from
github.com/kjd/root-zone-history. Each change had to start from the
serial the zone was at, and every record it deletes had to be in the
zone; where either failed, the chain started again from IANA's next
full copy of a serial the journal reaches.

The code is on the branch `claude/journal-1798055665`, from pull
request 81, closed unmerged: `tools/journal.ts`, which reads the
journal and rebuilds the zones (about 8 seconds for the whole
journal), a `saveroot-journal` source for `tools/import`, a migration
that ranks rebuilt copies after copies received whole, a draft
decision record, tests and a fuzz test.

## What was found

- 3,562 zones were rebuilt, with one break.
- The journal fills no gaps. IANA's corpus has every serial it reaches,
  and 2,401 more in the same span: IXFR condenses the changes made
  between two transfers into one.
- 2,858 rebuilt zones have the same records as IANA's copies of the
  same serials, TTLs included. 704 do not:
  - 234, from 2006041001 to 2006110601, have different records: mil's
    glue (below);
  - 366, from 2007070600 to 2010031001, differ in TTLs alone: the
    root-servers.net addresses and arpa's NS records (below). Since
    IANA's TTLs then are the file's, these are no evidence that the
    records differed, only the TTLs served;
  - 104, from 2010041500 to 2010071401, are the journal's DURZ
    signatures (below).

### IANA's copies before mid-2010 record no TTL per record

Until 2010071501, the files in IANA's corpus are master files with two
`$TTL` lines: 518400 for the apex NS records and the root-servers.net
addresses, 172800 for everything after. No record has a TTL of its
own. From 2010071501, every record has one. So before July 2010, a
TTL read from IANA's corpus is the file's, and says little about what
was served.

### July 2007 to March 2010: two sets of TTLs for the same serials

Until 4 July 2007, the zone the journal's server held had the
root-servers.net addresses at TTL 3600000, the value in the root hints
file, and arpa's NS records at 518400: change 793
(2007070301 to 2007070401) deletes them at those TTLs. From then until
change 1904 (2010031001 to 2010031101), the journal switches between
that set and IANA's (518400 and 172800) 478 times, often from one
change to the next. After 11 March 2010 it keeps IANA's values.

It looks as though the server was transferring from two masters that
served the same serials with different TTLs. That has not been
confirmed.

### mil, July 2005 to November 2006

- When the journal starts, in July 2005, the server's zone already has
  CON1.NIPR.MIL at 207.132.116.25. IANA's copies have 199.252.175.234.
- Change 289 (2006040901 to 2006041001) moves CON2.NIPR.MIL from
  199.252.173.234 to 199.252.162.234. IANA's copies keep
  199.252.173.234.
- The server's mil records, NS and glue, have TTL 86400. IANA's have
  the file's 172800.
- IANA's copies change to 207.132.116.25 and 199.252.162.234 on
  7 November 2006 (2006110700). That day, change 523 (2006110601 to
  2006110701) rewrites all of mil's records at 172800. It deletes CON1 at
  207.132.116.25, which IANA's 2006110601 does not have, and that is
  the one break in the chain.

So, for some sixteen months, the zone the server held and the files
in IANA's corpus disagreed about mil's name servers.

### The DURZ, April to July 2010

From 15 April to 14 July 2010, the journal's zones are signed with the
deliberately unvalidatable root zone of DNSSEC's roll-out: a DNSKEY
that cannot be used, NSEC records and their signatures. IANA's copies
of those serials are unsigned. No signature in them can be checked
against the root's trust anchors, so the Worker would quarantine them
as it does any signed copy that fails its checks.

## What a later import would have to allow for

- A rebuilt zone's records that the journal never touched are IANA's
  base carried forward. So, before the root zone was signed, a rebuilt
  copy partly agrees with IANA's because it was made from it, and that
  agreement is not independent. Before July 2007, the TTLs of those
  records in a rebuilt zone are IANA's file's, not the server's.
- From July 2010, the journal adds every signature again as it is
  refreshed, so a signed rebuilt copy is checked on its own.
- One idea, not decided: count a rebuilt copy as agreement only once
  the root zone is signed.
- Rebuilt copies should never be worked from while a copy received
  whole, as well checked, is held. Otherwise a serial's diffs would
  depend on which copy happened to be preferred, and could flip between
  two distributions. The journal reaches no serial that IANA's corpus
  lacks, so no serial would have a rebuilt copy as the only one to work
  from; if a later source did, the rebuilt copy would be worked from,
  as the best held.

## What would settle it

- How the journal's server was fed: which masters it transferred from
  between 2005 and 2014, and whether that changed around November
  2006, July 2007 and March 2010.
- Copies of the zone as it was served between 2005 and 2010, from
  other archives, to say which TTLs and which mil glue were served,
  and by whom.
