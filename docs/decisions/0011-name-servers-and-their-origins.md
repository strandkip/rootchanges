# 0011. The root's name servers, their addresses and their origin AS are recorded, with where each came from

- **Status:** Accepted (Joe, 20 December 2026)
- **Recorded:** 20 December 2026

## Decision

From the newest revision on, rootchanges records:

- **The name servers** each revision names, by NS records at the apex
  and at every delegation.
- **Their addresses**, in two kinds, each with its provenance:
  - `root zone glue`: the A and AAAA records the revision itself
    holds for the name, recorded once for each new revision;
  - `dns`: what a validating resolver (Cloudflare's, over DoH) answers
    for the name's A and AAAA, with whether the answer validated, at
    most once a day for each name. Since 21 December 2026 (Joe), each
    revision we fetch also has every name it names looked up straight
    after, for it, up to 150 names a run, ten at once, before the
    run's other work; the lookup keeps the revision's serial.

  The two can differ, which is part of why both are kept.
- **Who originates each address**, the union of both kinds: the prefix
  and origin AS, from `Team Cymru` (its DNS interface,
  `origin.asn.cymru.com` and `origin6.asn.cymru.com`) and from
  `Cloudflare Radar` (its `bgp/routes/pfx2as` API, with longest prefix
  match), each at most once a day for each address. A prefix with
  more than one origin is a mapping for each. Radar needs a token
  (`RADAR_TOKEN`, docs/setup.md); without one, it is not asked.

Every fact keeps when it was first and last seen, so that a history
builds up: a change shows as a new row, an unchanged answer moves its
row's last seen time on. A lookup that fails counts as asked, and is
tried again the next day. The resolver's and Radar's answers are
held to limits far beyond any real one (64 KiB a body, 64 records, 512
characters a field), so that a fault on their side costs a lookup and
nothing more (Joe, 20 December 2026).

Since 21 December 2026, each lookup in the DNS is also kept whole,
with when it was made and whether both queries were answered, so that
decision 0013's check of glue against the DNS can say what one lookup
gave (Joe, 21 December 2026).

The lookups take turns with the rest of each scheduled run's work
(`src/work.ts`). Nothing is shown on the pages yet, and older
revisions are not back-filled: both are for later.

## Reason

The root zone names who serves each TLD; where those servers are on
the Internet, and whose networks carry them, is the next question an
operator asks, and the answer changes over time. Neither the zone nor
the DNS alone is the whole truth: glue can go stale, and an
authoritative answer can differ from it. No public service answers
"who originated this address on a date in the past" (Radar's pfx2as
has no date), so the history has to be recorded as it happens, with
two independent sources and the provenance of each answer, and a
back-fill from archives of routing data (CAIDA's prefix2as, RouteViews,
RIPE RIS) left for later.
