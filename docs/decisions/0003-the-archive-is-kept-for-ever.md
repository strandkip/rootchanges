# 0003. The archive is kept for ever

- **Status:** Accepted (Joe, 19 December 2026)
- **Recorded:** 19 December 2026

## Decision

Every revision of the root zone that rootchanges fetches or is given is
kept for ever, with no automatic expiry. If the archive ever has to be
cut down, that is done by hand, as an exception, after the old
revisions have been copied somewhere else.

What is declared, on the front page and in the README, is what the
archive holds: the root zone and nothing else, which grows by about
1 GB a year at most. Everything else rootchanges keeps has a limit:
the list of recent problems keeps the newest 100, and each server's
record is one row, overwritten.

## Reason

This departs from conventions decision 0005, which asks for a bounded
limit on any data kept. The archive is the point of rootchanges: a
revision missed or dropped is gone, since only the latest is ever
published. Decision 0005's worries are a disk filling unnoticed and
personal data kept too long. The root zone is public data about
delegations, not about people, and its growth is set by how often IANA
publishes, about 1 GB a year, which R2 holds for a few cents a month.
