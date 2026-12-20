# 0010. Each serial's records are served from the copy held with most confidence

- **Status:** Accepted (Joe, 20 December 2026)
- **Recorded:** 20 December 2026
- **Replaces:** what decision 0007 says is offered for download

## Decision

Each revision's page offers one download of its records,
`/SERIAL.zone.gz`: the canonical form (decision 0006) of the records
held with most confidence, each record once, in canonical order, one
per line. Comment lines head it, saying what it is, its content
digest, the confidence, and which copies hold the same records. It is
offered only if a copy from a source whose terms allow datasets
derived from it holds those same records, by content digest. If the
copies held with most confidence differ, nothing is offered.

A source's flag in `sources` says just that: `derived`, its terms
allow derived datasets. It replaces `downloads` (migration 0013); the
two sources that had it, our own fetches and the IANA corpus, which is
in the public domain, allow both. A source without it still counts
towards confidence, but never decides what is served.

Only our own fetches are offered as received. Other sources' files
are named on the revision pages, not linked.

## Reason

What is served is the site's own dataset, derived from the copies it
holds: the records it trusts most, with what it knows of their
confidence and provenance. In many cases the records are the same as
a source's, but served that way they are a derivative, so the question
to ask of a source's terms is whether they allow derived datasets
(Joe, 20 December 2026). Redistributing a source's files as received
is a different permission, and each source's own repository already
offers them.

The records served for a serial can change while a better copy is
still to come, so they are kept for a minute, like the pages, not for
ever like the files.
