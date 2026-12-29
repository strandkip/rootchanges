# 0007. Archives come in through an inbox, and their files are offered only where their terms allow

- **Status:** Accepted (Joe, 19 December 2026); what is offered for
  download superseded by [0010](0010-records-served-from-the-best-copy.md)
- **Recorded:** 19 December 2026

## Decision

Zones from other people's archives reach the archive through an inbox
in R2. `tools/import`, run by hand from the Import workflow, puts each
zone at `inbox/SOURCE/NAME.zone.gz`, gzipped, and then a sidecar,
`NAME.json`, saying where it came from: `source`, `fetchedAt` and
`provenance`, and nothing else. SOURCE must name a row in `sources`.

The Worker's cron runs every minute, polling on every fifteenth as
before, and files up to four inbox zones a run. Each is read, put in
canonical form and checked as well as it can be: ZONEMD and DNSSEC
where there is a ZONEMD it can check (`checks` 2), every signature
where there is none (1), nothing before the root was signed (0). A
signed zone that passes neither is quarantined, and so is a zone dated
after 15 July 2010 with no DNSKEY, since every root zone from then on is
signed. A zone whose serial is dated more than two days ahead is
refused; nearer than that, clocks and time zones could explain it, and
its checks have to answer for it. A copy whose records
the source already holds for that serial is dropped (decision card,
19 December 2026: one copy per content per source). A zone that cannot
be read is refused, noted as a problem, and taken out of the inbox; a
failure of R2 or D1 leaves it for the next run.

Each source records the terms its files come with, as far as they are
known, in `terms`, shown on `/sources`, and whether its files may be
downloaded from here, in `downloads`. That is off for every source
until its terms are known to allow it (Joe, 19 December 2026); our own
fetches may always be downloaded. Whether a source may be shown at all
stays a separate choice (decision 0005).

The first source is IANA's corpus, kjd/root-zone-history on GitHub,
17,468 serials from 1999. Each is dated by its serial, YYYYMMDDNN as
NN:00 UTC that day, as its README says. Its README puts the root zone
in the public domain, so Joe allowed it, shown and downloadable, from
the start (19 December 2026): each zone appears as it is filed.

## Reason

The importer uploads through Cloudflare's API, as wrangler does, with
the token that deploys; neither sets an object's custom metadata, so
the sidecar carries what the Worker records. The Worker does the filing so that an archive's
zones are checked by the same code as our own fetches, in one place.
A trickle each minute keeps each run well inside the Worker's CPU
limit; 17,468 zones take about three days.

Showing a revision's records and offering a copy of someone else's
file are different things: the second redistributes their work, and
their terms may not allow it. So the second waits for the terms.

Two things learnt from the corpus: zones from 2010 give the SOA no
TTL and set `$TTL` after it, which BIND reads as the SOA's MINIMUM
followed by `$TTL`; and from September to December 2023 the root
carried a placeholder ZONEMD with a private hash algorithm, which
cannot be checked, so those zones are graded by their signatures, as
if they had no ZONEMD (RFC 8976 section 4).
