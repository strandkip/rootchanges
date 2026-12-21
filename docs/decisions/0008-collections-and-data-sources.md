# 0008. A copy has a collection and a data source, and is kept once for each

- **Status:** Accepted (Joe, 20 December 2026)
- **Recorded:** 20 December 2026

## Decision

Every copy of a revision says two things about where it came from:

- its **collection**, the archive that holds it: our own fetches, IANA's
  corpus, TLDR, TLDR-2. That is `origin`, a row in `sources`, which
  keeps its terms and whether it may be shown or downloaded (decisions
  0005 and 0007);
- its **data source**, where its bytes came from: a root server
  (`k.root-servers.net`), one of ICANN's transfer servers, the host a
  zone file came from (`www.internic.net`), `IANA`, or `unknown`. That
  is the new column `data_source` in `revisions`.

A collection keeps one copy of a serial's records for each data source,
not one in all (which replaces "one copy per content per source" in
decision 0007). So when b, c, f, g and k each gave the same records,
TLDR's five copies are all filed, each with its server, and the bytes
of each are kept as received. A server that gave the same records more
than once is kept once, its earliest copy, with the count in its
provenance.

Our own fetches name the server or host they came from. TLDR and TLDR-2
name the root server whose file each copy is. IANA's corpus is `IANA`
from 21 July 2011, the day IANA's Root Zone Management system went
live (serials from 2011072100), and `unknown` before, when its files
were what others had given it (Joe, 20 December 2026).

## What it is for

Agreement between copies is evidence that a revision is what was
published, before ZONEMD, but not all agreement is equal. Copies from
several servers, gathered by one collector, show that no server or
transfer spoilt them, but share whatever mistakes the collector made.
Copies in several collections show that no collector did either. So
the two confidence levels left free in `confidence` are meant for
these, once copies are compared:

- 2: the same records from two or more known data sources in one
  collection;
- 3: the same records in two or more collections.

`unknown` never counts as a data source distinct from another. That
work is still to do; this decision only keeps what it needs.

Decision 0014 replaced these two levels with a rule that counts both
kinds of agreement alike.

## Reason

Keeping one copy a content threw away the other servers' bytes, which
goes against keeping what was received as it was (decision 0003), and
it lost the difference between five servers agreeing and five
collections agreeing. The cost is more copies of the same records in
R2, a few times as many for the years the TLDR archives cover, and
more filing; R2 storage is cheap, and the filing only takes longer.
To make up for it, the Worker files ten inbox zones a minute rather
than four: one costs about half a second of CPU time, well inside the
minute's 60 s.

A data source is a column rather than a collection of its own, so that
each archive keeps one row in `sources`, with one set of terms, and
`/sources` stays one line a repository.
