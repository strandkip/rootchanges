# 0005. A source's revisions are shown only once it is allowed

- **Status:** Accepted (Joe, 19 December 2026)
- **Recorded:** 19 December 2026

## Decision

Every revision records its source, and D1's `sources` table says, for
each source, whether its revisions may be shown. Revisions from a
source not yet allowed are fetched, checked and held like any other,
but nothing public sees them: no page, download, feed, chart or
number, and nothing is worked out from them. The queries that serve
the public read the `shown` view, which leaves them out.

rootchanges' own fetches, IANA's file and zone transfers, are a source
that is always allowed. Archives from other people are not allowed
until their keepers have agreed; the maintainer allows a source by
setting its `usable` to 1, with the one command in
`migrations/0005_sources.sql`.

Each allowed source is listed at `/sources` (and `/sources.txt`),
with its `credit`, saying what it is and whose, and how much it holds:
zones, earliest and latest serials, and how many of the days in its
span it covers, with its gaps (Joe, 19 December 2026). A source not
allowed is not listed.

The first such archives are the fanf2/saveroot repository on GitHub
(zone transfers from 2014 to 2021) and the BIND journal in it (changes
from 2005 to 2014). Joe asks the repository's owner first. Nobody is
named here, or in a source's credit, until they have agreed to be
(Joe, 19 December 2026): until then a credit names the dataset and
where it is.

## Reason

Nothing restricts republishing the root zone itself, but an archive
of it is someone's work, and asking first is the courteous thing to
do (Joe, 19 December 2026). Holding the revisions before the answer
comes means they can be imported and checked in the meantime, and
shown at once when it does.

Taking a source back out after it was allowed needs more than the
flag: what was worked out from its revisions stays until those rows
in `changes`, `tld_changes` and `stats` are deleted, and the
revisions after them worked out again.
