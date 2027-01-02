# rootchanges: context for agents

Read the [Strandkip conventions](https://github.com/strandkip/conventions)
first. This file covers what is specific to rootchanges. The design is
in [docs/decisions/0002-design.md](docs/decisions/0002-design.md); read
it before changing behaviour.

## What it is for

A Worker that keeps every revision of the DNS root zone, checked, and,
in time, says what changed in each, draws visualisations of it, and tells
subscribers. The maintainer works on DNS for a living, and wrote the
first rootchanges (github.com/ableyjoe/rootchanges, 2015, read-only
reference: never work in it). Get the DNS exactly right.

## Layout

- `src/name.ts`: names, their presentation and wire forms, canonical
  order.
- `src/rdata.ts`: RDATA from presentation format, per type, and each
  type's layout for decompressing and lowercasing names.
- `src/zone.ts`: master files (RFC 1035 section 5) to records in
  canonical form.
- `src/zonemd.ts`: ZONEMD's SIMPLE digest and checking it.
- `src/dnssec.ts`: the DNSKEY and ZONEMD signatures, against the root
  trust anchors; cut down from korimako's.
- `src/wire.ts`: SOA and AXFR queries and their answers.
- `src/servers.ts`: the servers, and the order to ask them in.
- `src/poll.ts`: one poll, with the network and the archive passed in.
- `src/present.ts`: records in presentation format, as dig prints
  them. `src/registry.ts`: algorithm and digest names, from
  korimako's snapshot of the IANA registries.
- `src/diff.ts`: what changed between two revisions, record by record
  and as one line per delegation. `src/events.ts`: what happened in a
  revision, in sentences (keys described by `src/strength.ts`), from what `src/diff.ts` gathers: the
  events log (decision 0012). `src/compliance.ts`: each revision's
  checks against what governs the root zone, each with its
  reference and the date it took effect (decision 0013).
  `src/confidence.ts`: each copy's confidence, from its evidence, by
  a written rule; `src/sidecar.ts`: the JSON beside each download
  (decision 0014). `src/summary.ts`: the text of a
  revision's summary. `src/derive.ts`: reading revisions back from R2
  and working out what changed, after each poll. `src/feed.ts`: the
  Atom feeds. `src/coverage.ts`: which days the archive holds, from
  the dates in the serials, and the strip that draws them.
  `src/canonical.ts`: each revision's records in canonical form,
  and its content digest, after each poll (decision 0006).
  `src/work.ts`: how a scheduled run shares its time among the
  inbox, working out, canonical forms and the name servers' lookups.
  `src/nameservers.ts`: the newest revision's name servers, their
  addresses from glue and from the DNS (daily, and for each revision
  we fetch, from `ns_due`, by `revisionLookups`), and who originates
  each, from Team Cymru and Cloudflare Radar (decision 0011).
  `src/ianadb.ts`: IANA's root zone database, fetched daily as JSON,
  each version kept in R2 under `references/`, for the compliance
  checks (decision 0013).
  `src/stats.ts`: the numbers behind the visualisations, one row per
  revision in D1's `stats`, worked out with the changes.
  `src/chart.ts`: what the charts share (frame, axis, names,
  hover columns, style). `src/size.ts`: the chart of the root zone's size.
  `src/signing.ts`: the DNSSEC charts. `src/keys.ts`: the root's
  own keys, from the apex DNSKEYs that `src/stats.ts` records with
  each revision's numbers. `src/tlds.ts`: the
  TLD types that the names alone would get wrong, generated from
  IANA's root zone database by `tools/tlds.ts` (`make tlds`); do not
  edit it by hand.
  `src/notes.ts`: notes (decision 0015), people's words about
  events, read from `notes/`, one file each, its format in
  `notes/README.md`; `tools/notes.ts` (`make notes`) builds them into
  `src/notes.data.ts`, committed with them, which a test holds to the
  files. Do not edit it by hand, and write no note in anyone's name.
  `src/pictures.ts`: the picture in a feed post (decision 0015),
  which chart goes with which events, drawn as it stood at that
  revision, made a PNG once by Browser Run through the `BROWSER`
  binding and kept in R2 under `derived/pictures/`.
  `src/icons.ts`: the site's icon, the gull under a bell jar, at
  `/favicon.svg`, `/favicon.ico` and `/apple-touch-icon.png`, linked
  from every page's head and named as the feeds' icon; and the front
  page's drawings at `/art/NAME.svg`: the Root Zone Museum seal and a
  gull for each theme, all facing the camera. They are drawn in
  strandkip/private (`graphics/avatars/`) and copied into `art/`;
  `make icons` builds `src/icons.data.ts` from them, and a test holds
  the two equal. The artwork is © Joe Abley, all rights reserved, under
  `LICENCE.artwork`, not ISC.
- `src/inbox.ts`: filing zones from other people's archives, which
  `tools/import` puts in R2 under `inbox/`, a few each minute
  (decision 0007). `.github/workflows/import.yml` runs it, by hand.
  It and the deploy take their Cloudflare token from the `production`
  environment, which only `main` may use.
- `src/front.ts`: the cache and the limit in front of the pages.
  `src/client.ts`: whom a request is counted against, an address or an
  IPv6 /64; the same file as korimako's.
- `src/net.ts`: the Workers network, the only file that imports
  `cloudflare:sockets`. `src/store.ts`: R2 and D1. `src/page.ts`: the
  front page, the themes' pages (`/archive`, `/today`, `/history`,
  `/events`, decision 0012; `/compliance`, decision 0013) and the
  rest, each with its text twin; each revision's page lists what its
  checks found.
  `src/index.ts`: the Worker.
- `migrations/`: D1's schema, applied by CI before each deploy. A
  revision whose `stats` row lacks a column added later (`keys` is
  NULL) is pending again, so the next scheduled runs fill it in.
- `test/helpers.ts`: a root zone signed with keys made on the spot, a
  fake network, an archive in memory. `test/rfc8976/`: RFC 8976's
  example zones, as printed.

## Rules learnt so far

- The archive is the product: what R2 holds under `zones/` and
  `quarantine/` is the bytes as received, and nothing else is
  precious. Everything in D1, the canonical forms under `canonical/`
  (decision 0006), and the full diffs under `derived/` in
  R2, can be rebuilt from those objects and their metadata. Never
  delete or rewrite a revision. To redo what changed in one, delete
  its row in `changes`: the next scheduled run works it out again.
  `pending()` looks only when a trigger has counted something that could
  make one pending (`look`, migration 0033), or after an hour: a new
  reason to be pending needs a trigger too.
  Pending revisions are worked out newest first, so that a back-fill
  never holds up today's; a revision's `stats` row depends on it
  alone, so filing an older one never deletes it.
- A revision is compared only with the one before it if that is at
  most a week earlier (`MAX_GAP_DAYS` in `src/derive.ts`), by the
  dates in their serials (when the copies were fetched, for a serial
  that is not a date). Further back, while an archive is being
  filed, it is worked out as a baseline with `nearest` naming the
  revision too far back: a diff across years is no one revision's
  changes, and costs minutes of CPU (Joe, 21 December 2026). Its
  numbers and its own checks are still worked out, but it has no
  events, from its checks or otherwise; filing a revision between
  them works it out again (`rederiveAfter`).
- Serials are YYYYMMDDNN from 1999, but YYMMDD in 1993 and 1994
  (930311, in files that archives name 19930311); all are dates (Joe,
  23 December 2026, when the files' names were taken for their
  serials; the SOAs, seen 2 January 2027, say YYMMDD). To work with
  one, bound, compare or date it, take its normal form, `normalSerial`
  or `NORMAL_SERIAL_SQL` in `src/coverage.ts`: YYYYMMDDNN as it is,
  YYYYMMDD as YYYYMMDD99, YYMMDD from 1980 to 1999 as 19YYMMDD99,
  anything else null. For a date, go through
  `serialDate`, `dayOf` or `SERIAL_DATE_SQL`, never `serial / 100`.
  The normal form is never shown: pages, names and URLs use the
  serial as published.
- Feed entries are HTML made from the text summary by `entryHtml`
  (decision 0015): sentences become paragraphs, indented lines a list,
  and only the site's own addresses become links.
- Summaries say what changed in an operator's terms, one line per
  delegation, and never list RRSIG, NSEC or the SOA serial, which
  change every time. A test zone's TLDs include an IDN (`xn--`),
  since the old rootchanges' patterns missed them.
- Ask only authoritative servers for the SOA, with RD clear, and treat
  an answer without AA as a failure: the root SOA's TTL is a day, so a
  resolver can be a day behind (Joe, 19 December 2026).
- Never transfer from a server whose SOA is older than the newest seen
  (Joe, 19 December 2026).
- Only our own fetches are offered as received; other sources' files
  are named, not linked, and `/zones/…` answers 404 for them. What is
  offered for each serial is `/SERIAL.zone.gz`: the records held with
  most confidence, in canonical form, headed by comments saying what
  they are and which copies hold them, and only if a source whose row
  in `sources` has `derived` set holds the same records. `derived`
  means its terms allow datasets derived from it, and waits until they
  are known to (Joe, 20 December 2026, decision 0010, replacing the
  `downloads` flag of 19 December). Each source's `terms` says what is
  known of them.
- Each copy has a `confidence` from 1, the lowest, to 5, worked out
  by the rule in `src/confidence.ts` from evidence kept with it: its
  checks, and how many independent copies hold its records
  (`agreeing`). 5 ZONEMD and DNSSEC; 4 DNSSEC and two or more copies
  agree; 3 DNSSEC alone, or three or more agree with nothing to check;
  2 two agree; 1 one copy, or failed (Joe, 21 December 2026, decision
  0014). Copies are independent across collections, or across known
  data sources in one. Changing the rule means raising
  `CONFIDENCE_RULE`: the scheduled runs grade everything again. Each
  download has a sidecar, `/SERIAL.zone.gz.json`, saying how it was
  made and why it is trusted.
- Master files from archives omit TTLs in the ways BIND allows, and
  `zone.ts` reads them as BIND's `master.c` does: `$TTL` before the
  last TTL given, and an SOA with neither takes its MINIMUM.
- The pages that draw the whole archive (`/`, `/compliance`, `/size`,
  `/dnssec`, `/keys`, `/archive`, `/coverage`, `/sources`) get their rows
  through `pageRows` in `src/pagerows.ts`: a scheduled run works them out
  once for everybody and keeps them in R2 under `derived/pages/`, at most
  every 14 minutes and at least every 6 hours, before its queues, which
  may use up its time, and never in a polling run. A write that changes what
  they show calls `noteChange` in `src/store.ts` first; a migration that
  does sets `changed_at` in `page_rows`.
- D1 charges for rows read, by the billion here. What runs each minute,
  for each zone filed or for each page a robot can ask for looks up its
  serials by index: `EXISTS (SELECT 1 FROM shown WHERE serial = ...)`,
  never `serial IN (SELECT serial FROM shown)`, and never `min()`,
  `max()` or a join over all of `preferred`. A test reads the plans of
  these queries; `pending()` alone may scan, each table once (January
  2027).
- Public queries read the `shown` view, never `revisions`, and the
  tables worked out from revisions (`changes`, `tld_changes`, `stats`)
  only for serials in it: a source's revisions are shown only once
  its row in `sources` is usable (decision 0005). Our own fetches
  always are. R2 objects are served only after such a query: zones
  by `byObject`, diffs by `changes`. What is worked out from a
  serial is worked out from its `preferred` copy.
- Name no one, in the repository, a source's credit, a commit or a
  pull request, until they have agreed to be named (Joe, 19 December
  2026). Until then, credit the dataset and where it is.
- E and F: their addresses are on Cloudflare's edge, so a Worker
  cannot reach them, because Cloudflare provides additional
  infrastructure that supports them. Cloudflare does not run them: E is
  run by NASA, F by ISC. Never write or imply otherwise.
- The root zone is normally published twice a day; three or four
  revisions in a day happens, rarely, and is not an error.
- ZONEMD's SIMPLE digest includes occluded data and non-apex ZONEMD
  records, and leaves out the apex ZONEMD RRset and its RRSIGs. RFC
  8976's appendix A zones are the test.
- NSEC's next name is not lowercased in canonical form (RFC 6840
  section 5.1); RRSIG's signer is.
- A zone's signatures are checked against what must be signed, not only
  against those it has: the apex's RRsets, every DS and NSEC, and the
  NSEC chain itself. `checkSignatures` fails a zone with one missing.
- What a zone can cost is limited: `MAX_RECORDS` and `MAX_FIELDS` in
  `src/zone.ts`, `MAX_APEX` in `src/dnssec.ts`, and the changes and
  events kept for a revision (`keep` in `src/derive.ts`). An item that
  `MAX_TRIES` runs begin and none finishes is given up, by its count in
  D1's `tries`: a run that is out of memory cannot say so.
- Every request goes through `src/front.ts`: Cloudflare's cache first,
  for answers with `FRESH` alone, then a limit for each client on the
  rest. A page must not read its query string, which the cache leaves
  out. Zones as received never go into the cache, so that a source made
  unusable stops being served.
- Everything from the network is hostile: every read in `wire.ts` is
  bounded, compression pointers must point backwards, and the parsers
  throw only `WireError` and `ZoneError`; `test/fuzz.test.ts` holds them
  to it.
- After its poll, each scheduled run shares the time the poll leaves
  among the inbox, working out what changed and canonical forms, one
  item from each in turn (`src/work.ts`), with no fixed share: a long
  queue gets the time an empty one leaves (Joe, 20 December 2026).
  None begins an item, or fetches its batch, after 45 seconds past its
  scheduled minute (`RUN_MS` in `src/index.ts`), so that it is done
  before the next run begins: two runs at once took the same inbox
  zone (20 December 2026). A run that starts more than 45 seconds late
  does nothing, and the next one does. Each queue takes one batch of
  up to 50 a run, so that an item that fails and stays is tried once a
  run, not over and over.
- Name servers' addresses and their origin AS are facts with a
  provenance: glue (`root zone glue`) or the DNS (`dns`) for an
  address, `Team Cymru` or `Cloudflare Radar` for an origin, each with
  when it was first and last seen (Joe, 20 December 2026, decision
  0011). Keep every source's answer; never merge them into one.
  Each revision we fetch has its name servers looked up for it, straight
  after, before a run's other work (`revisionLookups`): the glue check
  compares the revision with those, not with the daily round, which
  could miss most names while back-fill work took the runs (Joe, 21
  December 2026). Archive revisions get none: today's DNS says nothing
  of them.
- Text that names a key by its tag describes it too: its algorithm,
  an RSA key's modulus, the symmetric key it is comparable to (NIST SP
  800-57 Part 1, table 2) and whether its algorithm is traditional or
  post-quantum (RFC 9794), from `src/strength.ts`. Chart legends are
  left short (Joe, 21 December 2026).
- The tests run under plain Node.js with type stripping: erasable
  TypeScript only (no enums, namespaces or parameter properties), and
  imports name the `.ts` file.
- No runtime dependencies. Development dependencies are pinned exactly.

## Build and test

    make test      # Node.js 22.6 or later, nothing else
    npm ci && make check

When adding tests, break the code on purpose and check that they
notice: a mutant that weakens the compression-pointer check loops for
ever, which shows as a timeout, not a failure.

## Review

`.github/workflows/review.yml` has Lumo review each pull request once,
when it is opened or marked ready, as strandkip/conventions decision
0011 describes. Check each finding against the code and answer it by
number before changing anything; add the label `review` to ask again.
Once every finding is answered, add the label `answered`: Lumo then
checks the answers against the code, once, and labels the pull
request `consensus` or `no-consensus` (decision 0012).
