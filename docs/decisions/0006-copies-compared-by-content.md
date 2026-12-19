# 0006. Copies of a serial are compared by what they hold

- **Status:** Accepted (Joe, 19 December 2026)
- **Recorded:** 19 December 2026

## Decision

Once a revision is filed, its records are put in one form: canonical
(RFC 4034 section 6.2), in canonical order, each record once, one per
line as dig prints them. That form is kept in R2 under
`canonical/XX/DIGEST.zone.gz`, once for each digest, and its SHA-256
is the revision's `content` in D1. It sits beside the bytes as
received, which stay exactly as they were (decision 0003).

Each revision also says how well it was checked, in `checks`: 2 for
ZONEMD and DNSSEC, 1 for DNSSEC alone, every signature in the zone,
for zones from before ZONEMD, and 0 for neither. Our own fetches are
2, or quarantined.

Of the copies of a serial that may be shown, the one worked from is
the best checked, then our own fetch over an archive's, then the first
fetched, then the lowest SHA-256; a quarantined copy never is. This is worked out each time,
by D1's `preferred` view, not stored.

## Reason

Archives hold the same serial many times: transfers from several root
servers, the file from IANA, and in one archive the same serial
committed every hour with its records in a different order each time.
Their bytes differ, but what matters is whether they hold the same
records. The content digest answers that without reading either copy,
and two digests that differ for one serial show that someone's copy
is wrong.

Agreed with Joe on 19 December 2026: sorting each zone into canonical
order to compare them is fine, and the form is kept beside the bytes,
not instead of them. Everything under `canonical/`, like `content`,
can be worked out again from the archive.
