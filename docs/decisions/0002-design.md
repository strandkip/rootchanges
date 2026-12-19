# rootchanges: the root zone over time, on Cloudflare Workers

- **Status:** Accepted (Joe, 19 December 2026, after review)
- **Recorded:** 19 December 2026

Name and address: rootchanges, at https://rootchanges.strandkip.nl
(Joe, 19 December 2026). The first pull request builds steps 1 and 2
of "The MVP, in order"; the rest is still to come.

## What it is for

A public site that keeps every revision of the root zone it can get,
says what changed in each, and draws pictures of how the root has
changed over the years. People can subscribe to a summary of each new
revision, and agents can ask it questions through MCP.

Three things matter more than anything else:

1. **The archive is the product.** Every revision is kept exactly as
   received, for ever (see "Retention"). Everything else (the diffs,
   the statistics, the pictures) is derived from the archive and can be
   thrown away and rebuilt from it. A bug in the diff code never costs
   data.
2. **Nothing unverified gets in quietly.** A fresh zone is checked with
   its ZONEMD and DNSSEC before it counts. Back-filled zones from
   archives say where they came from and what could be checked.
3. **It is exactly right about the DNS.** Changes are described the
   way an operator would describe them, RRset by RRset, with RRSIG and
   NSEC churn kept out of the summaries.

## Where the zones come from

The root zone is normally published twice a day, as serials
`YYYYMMDD00` and `YYYYMMDD01`. Some days have had three or four, but
those are exceptions. The page and the summaries treat an extra
revision as ordinary, not as an error. Only the latest is ever
on offer, so a revision missed is missed for good (unless an archive
has it). So the Worker polls often rather than fetching once a day.

- **Polling.** Every 15 minutes (a Cron Trigger runs every minute,
  for the inbox of decision 0007, and polls on every fifteenth) it asks for the root SOA
  over TCP from the transfer servers below, through `connect()` as
  korimako does, with RD clear. A new serial starts a fetch. That is
  96 small queries a day. The query must go to a server that holds the
  zone itself, never to a recursive resolver: the root SOA has a TTL
  of a day, so a resolver could go on answering with an old serial for
  up to 24 hours. A reply without AA set is treated as a failed poll
  (Joe, 19 December 2026).

  Each poll asks several servers, not one: four by default, taken from
  the ordered list below and spread across operators. The highest
  serial in any authoritative answer, compared by serial arithmetic
  (RFC 1982), is the newest. A transfer is then attempted only from a
  server whose own answer carried that serial: one still serving a
  revision we have already seen is passed over for this round, since
  anycast instances update at different moments and a lagging one
  would hand us a zone we already hold (Joe, 19 December 2026). The
  serial each server gave is recorded, which later allows a picture of
  how quickly new revisions reach the servers, as seen from Cloudflare's
  network.
- **HTTP.** `https://www.internic.net/domain/root.zone`, the file
  IANA's "Root Files" page (www.iana.org/domains/root/files) links to.
  This is the main source.
- **AXFR.** Over TCP from the Worker, from any server that will give
  it: ICANN's transfer servers, `lax.xfr.dns.icann.org`
  (2620:0:2d0:202::132) and `iad.xfr.dns.icann.org` (192.0.47.132),
  each with its other address too, and all thirteen root servers, by
  IPv4 and IPv6 (from the root hints korimako's `registry.ts` already
  holds). Used when HTTP fails or disagrees, and as a cross check. The
  first complete transfer that passes the checks below wins, and the
  rest are not tried.

  Each address's history is kept in D1: when it last worked, when it
  last failed and how. They are tried in that order: those that worked
  last time, then those never tried, then those that failed. Within
  each of those groups the order is random, so that over time every
  server that answers is asked, and the small burden of our queries is
  spread across all of them rather than falling on the same few (Joe,
  19 December 2026). A failed address goes to the back and is tried
  again at most once a day, so that one that starts working is noticed
  without beating our head against it every 15 minutes. The SOA poll
  uses the same list.

  E and F stay in the list, though they are not expected to work: their
  addresses are on Cloudflare's edge, where a Worker cannot reach them,
  because Cloudflare provides additional infrastructure that supports
  them. (E is run by NASA, F by ISC.) If that changes, the daily retry
  will find out (Joe, 19 December 2026).

### Checking a fresh zone

Since December 2023 the root zone carries a ZONEMD record (RFC 8976).
Today's: `. 86400 IN ZONEMD 2026121900 1 1 F320…BA9F`, scheme 1
(SIMPLE), hash 1 (SHA-384). On every fetch the Worker:

1. Parses the zone, and refuses it if the SOA serial is not the one
   the poll saw, or if it is malformed.
2. Recomputes the ZONEMD digest and compares it.
3. Validates the root DNSKEY RRset against the trust anchors (the IANA
   anchors korimako's `registry.ts` already holds; today the DNSKEY
   RRset has both KSK-2017, tag 20326, and KSK-2024, tag 38696), then
   the RRSIG over the ZONEMD with the ZSK. korimako's `dnssec.ts` does
   most of this already and is copied in.

A zone that passes is filed as verified. One that fails is kept, in a
quarantine area, and nothing is derived from it; the front page lists
it under recent problems. (Mail about it is for later: a Worker sends
mail only through Email Routing, which needs setting up.)
Lossless includes keeping the odd bad one.

## What is kept, and where

- **R2: the archive.** One object per revision,
  `zones/2026/2026121900.zone.gz`, holding the bytes exactly as fetched
  over HTTP, gzipped. A revision that had to come by AXFR is kept as
  `….axfr.gz`: the DNS messages as the server sent them, each after its
  two-octet length, which is lossless too and needs no code to write a
  zone file back out. The object's metadata records its SHA-256,
  ZONEMD digest, source, fetch time, and what was verified. Should two
  different files ever turn up for one serial, both are kept, under the
  serial and their hash. The raw zone is about 2 MB, so even three a
  day is well under 1 GB a year compressed: R2's free 10 GB lasts
  decades, and R2 charges nothing for reads out.
- **D1: what is derived.** An index of revisions, the changes between
  each one and the one before, and a row of statistics per revision for
  the pictures. All of it is rebuilt from R2 by one command (`make
  rebuild` runs a Worker route behind a secret), so a schema change is
  a rebuild, never a migration of precious data.
- **Downloads.** Each revision's page links to its file in R2, so the
  site is also a public archive (see "IANA's terms" below).

### IANA's terms

Nothing found restricts archiving or republishing the
root zone (checked 19 December 2026):

- IANA's licensing terms (www.iana.org/help/licensing-terms) dedicate
  the *protocol registries* to the public domain under CC0. They do
  not mention the root zone, but they show IANA's attitude: factual
  data, freely usable.
- The ICANN terms of service that IANA's pages link to (Root Files
  links them in its footer) say nothing about the root zone or
  about copying data. Their intellectual property clause keeps
  ICANN's rights in whatever it holds, and grants no licence. A list
  of delegations is factual data, which copyright hardly reaches.
- The zone is published for anyone to fetch, and the root servers
  hand it to anyone who asks for an AXFR.
- DNS-OARC's archive, daily from 2003 and patchier back to 1999, is
  for members only. That is OARC's own membership terms, not a
  restriction on the zone itself, but its copies should not be
  republished here without OARC's agreement.

So: each revision's page links to its file from the start. The front
page says where the zones came from, that they are offered as
received, and that it is not an IANA or ICANN service. A one-line
question to IANA would turn this reading into certainty.

### Retention

The archive is kept for ever, with no automatic expiry (Joe, 19
December 2026). That departs from conventions decision 0005, which
asks for a bounded limit, so the repository records it as a decision
of its own (0003), as korimako does for its departures. What is
declared, in the manual and on the front page, is that the archive
holds the root zone and nothing else and grows by about 1 GB a year.
If it ever has to be truncated, that is done by hand, as an exception,
after moving the old revisions to an archive elsewhere. Subscribers' webhook
addresses are the only personal data: they are deleted on
unsubscribe, and after 30 days of failed deliveries.

## Back-filling

Old zones go into an `inbox/` prefix in R2, by `wrangler r2 object
put` or rclone from Joe's Mac, with a small sidecar saying where they
came from. A Queue consumer files each one like a fresh zone, but
marks it `provenance: archive (NAME)` and records what could be
checked: ZONEMD from late 2023, DNSSEC from July 2010, nothing before
that. Order does not matter: when a zone lands between two others, the
diffs either side of it are recomputed. Gaps in the serial sequence
show on the timeline as gaps, not as one big change.

The first source is Joe's own archives, which may be republished
without constraint (Joe, 19 December 2026). Each source has a row in D1's
`sources`, and its revisions are shown only once it is marked usable
(decision 0005): the fanf2/saveroot repository on GitHub, zone
transfers from 2014 to 2021 and a BIND journal from 2005 to 2014,
waits on its owner's agreement, as do the mandatoryprogrammer/TLDR
and flotwig/TLDR-2 repositories, whose root zone transfers run from
2016 to 2019 and from 2022 to 2025. Copies of one serial from several
places are compared by their content digest (decision 0006). Others
to look at later:
DNS-OARC's archives (members only, so may not be republishable), and anyone running a long-lived
root server or local root (RFC 8806) who kept them. Worth asking on
dns-operations once there is something to show.

## What counts as a change

Each zone is reduced to its RRsets, names lower-cased and RDATA in
canonical form, and compared with the previous verified revision. A
change is reported per delegation, in the terms an operator would use:

- TLD added or removed.
- NS set changed (hosts added or removed).
- Glue changed (A or AAAA added or removed, per host).
- DS changed: added, removed, or replaced, with algorithm and digest
  type, so that "signed", "unsigned", "key roll" and "algorithm roll"
  can be told apart.
- At the apex: DNSKEY changes (ZSK and KSK rolls, revocations), SOA
  fields other than the serial, NS and root server glue, ZONEMD
  parameters.

RRSIG, NSEC and the SOA serial change every revision; they are counted
(and pictured, see below) but kept out of the summaries.

## The pictures, to begin with

Server-rendered SVG, no JavaScript, the way kereru draws its history,
with the same Content-Security-Policy as the www sites. Five to start:

1. **Timeline.** Every revision as a mark, sized by how many
   delegations changed, gaps shown. Click through to the revision's
   page: its summary, its full diff, its file.
2. **Size of the root.** TLDs over time, split by kind (ccTLD,
   legacy gTLD, new gTLD from 2013, IDN). As built, the types are
   those of IANA's root zone database, Country Code, Generic, Special
   Use (arpa) and Test, and IDNs are counted across them, since IANA
   treats an IDN as a writing system, not a type (Joe, 19 December
   2026). A two-letter TLD is a ccTLD and any other generic, except
   the 81 in `src/tlds.ts`, a snapshot of the database made by
   `make tlds`: the IDN ccTLDs, arpa and the reserved special-use
   names, and the IDN test TLDs of 2007 to 2013.
3. **DNSSEC.** Share of TLDs with a DS, and the mix of DS algorithms
   and digest types over time: RSA/SHA-1 giving way to RSA/SHA-256 and
   ECDSA, SHA-1 digests going.
4. **The root's own keys.** The apex DNSKEY RRset over time as bars:
   each ZSK's life, and the KSK roll now under way (KSK-2024 published
   beside KSK-2017).
5. **One TLD's history.** `/tld/nl` and so on: its NS, glue and DS as
   bars through time, with every change listed. The page people will
   link to.

More as they occur to us: IPv6 glue coverage, name server operators
shared across TLDs, churn per month, RRSIG validity windows, TTLs.

## Telling people

- **Atom feed** of revisions with their summaries, at `/feed`, and one
  per TLD at `/tld/nl/feed`. Costs nothing, can't be abused, works in
  any reader. Easy to forget, so it ships first.
- **Webhooks.** `POST /subscribe` with a URL and an optional filter
  (TLDs, kinds of change). Before anything is sent, the subscriber's
  URL must echo a challenge (as WebSub does), so the service cannot be
  pointed at someone else's server. Deliveries go through a Cloudflare
  Queue with retries and backoff, signed with an HMAC per subscriber
  (the Standard Webhooks headers), and hold both JSON and the text
  summary. Only https on port 443, no credentials in the URL, and never
  Cloudflare's own addresses or private ranges, as korimako holds DoH.
  Limits on subscribers per address and in total. Off until switched
  on in the config (decision 0006), so the feed can go live first.

The text summary, for a quiet revision:

```
Root zone 2026121901 (published 2026-12-19 ~12:00 UTC, verified ZONEMD)

  example: DS added: 12345 13 2 (ECDSA P-256, SHA-256). Now signed.
  foo: NS ns3.nic.foo removed; glue 192.0.2.53 removed.
  bar: TLD removed.

3 delegations changed; 1,442 TLDs. https://rootchanges.strandkip.nl/2026121901
```

An empty revision (signatures only) says so in one line.

## What the old rootchanges taught

github.com/ableyjoe/rootchanges (last touched 2015) ran `dig axfr`
from the LAX transfer server, `diff -u`'d it against the last copy,
turned the diff into one line per change with awk, and posted each to
Slack. A second script did the same for IANA's whois data per TLD.

Worth keeping:

- **One self-contained line per change**, naming the TLD, the kind of
  change and the serial: `EXAMPLE delegation signer keytag 12345 algorithm
  RSA-SHA256 digest SHA-256 added in root zone serial 2015081700`
  (the old format, with a made-up TLD). A
  line can be posted, quoted or filtered on its own. The summary
  format above keeps that, one line per change, plus a heading.
- **Key tags computed for DNSKEYs**, and algorithm and digest names
  rather than numbers. Here the names come from the IANA registry
  snapshot (as in korimako), not a hand-written table that stops at
  algorithm 14 (and has a stray `Y` in `ECDSAP256SHA256Y`).
- **Changes to IANA's records for a TLD**, not only the zone: a new
  manager or contact is root zone news too. Now read from RDAP
  (rdap.iana.org), as whēkau's `iana_tld` does, polled daily, and
  reported in the same stream. Not in the MVP, but planned for.
- **Posting to a chat channel.** People will want to point it at
  Slack, Mattermost or Discord. See below.

Worth avoiding:

- **A text diff of zone files.** It sees reordering, TTL or formatting
  differences as changes, and needs the old file to compare. The new
  one compares canonical RRsets.
- **Owner-name patterns that miss TLDs.** `[a-zA-Z]+\.` does not match
  `xn--p1ai.`, so IDN TLDs' changes never appeared. The new parser
  takes any owner name and tests use IDN TLDs throughout.
- **Trusting the transfer.** Two SOA records was the only check. The
  new one checks ZONEMD and DNSSEC.
- **A first run that reports everything.** With an empty old file, the
  first diff would have posted the whole root to Slack. The first
  revision of an archive, or after a gap, is reported as a baseline in
  one line, never as twenty thousand additions.
- **JSON built by pasting strings.** A quote in the text would have
  broken the payload. Payloads are built as objects and serialised.
- **One host name baked in.** `xfr.lax.dns.icann.org` has since become
  `lax.xfr.dns.icann.org`; the ordered server list above copes with
  that.

### Chat webhooks

Slack's, Mattermost's and Discord's incoming webhooks take a POST of
`{"text": ...}` and cannot answer a WebSub challenge. So a subscriber
can choose the `chat` format, limited to those services' own webhook
hosts. Instead of a challenge, the first message to the channel is a
link to confirm the subscription; nothing more is sent until someone
in the channel follows it. That proves whoever subscribed can read the
channel, which is what the challenge is for.

## MCP (Joe, 19 December 2026)

Worth having, because the history is what nothing else gives an
agent: korimako answers what the root says now, and whēkau's
`iana_tld` what IANA's database says now. Three tools at `/mcp`, read
only, rate limited like the others:

- `root_history`: one TLD's delegation (NS, glue, DS) at a date or
  serial, and its changes between two dates.
- `root_changes`: the summary of a revision, or of everything between
  two dates, optionally filtered by kind.
- `root_stats`: the numbers behind the pictures at a date (TLD count,
  signed share, algorithm mix, root keys).

## Shape of the code

As korimako, kereru and whēkau: TypeScript within erasable syntax,
tests under plain Node with type stripping, no runtime dependencies,
`make test` and `make check`, CI deploys `main` with wrangler, Lumo
review. The zone parser, the canonical comparison and the summaries
are pure functions over bytes, tested against small zones made for the
purpose and one real root zone fixture (public data, so it may go in
the repository; about 600 KB gzipped, or trimmed).

- `src/zone.ts`: master-file parser for what the root zone uses (and
  what old archives may), canonical RRsets.
- `src/zonemd.ts`, `src/dnssec.ts` (from korimako): verification.
- `src/diff.ts`, `src/summary.ts`: changes and their text.
- `src/fetch.ts`: polling, HTTP and AXFR. `src/net.ts`: the only file
  that imports `cloudflare:sockets`.
- `src/ingest.ts`: filing a zone, recomputing neighbours' diffs.
- `src/stats.ts`, `src/svg.ts`, `src/page.ts`: the pictures and pages.
- `src/hooks.ts`: subscriptions and deliveries. `src/mcp.ts`.

A root zone of ~22,000 records parses and diffs in well under a second
of CPU; ingestion runs from a Queue consumer, whose CPU limit can be
raised to minutes if a rebuild of many revisions needs it.

## The MVP, in order

1. Repository, decision 0001, this design as 0002.
2. Polling, HTTP fetch, ZONEMD and DNSSEC checks, R2 archive. Ship
   this first: every day it is not running loses two revisions.
3. Diffs, the revision pages and the Atom feeds.
4. Pictures 1 to 5.
5. Back-fill inbox.
6. Webhooks, then MCP.

## Settled in review (Joe, 19 December 2026)

1. The name is rootchanges, for the repository, the Worker and the
   address.
2. The archive is kept for ever (see Retention, and decision 0003).
3. Joe has archives to back-fill from, with no constraints on use, so
   old revisions are downloadable like new ones.
4. Downloads are offered from the start (see "IANA's terms").
5. The old rootchanges was read (see "What the old rootchanges
   taught").
