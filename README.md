# rootchanges

Every revision of the DNS root zone, kept exactly as it was published
and checked before it is kept, on Cloudflare Workers. It says what
changed in each revision, draws visualisations of how the root zone has
changed over the years, and in time will tell subscribers about each
new one.
At https://rootchanges.org. Its first address,
https://rootchanges.strandkip.nl, redirects there, and the Atom feeds'
entry IDs keep it, so that no reader sees an entry twice.

The name and the idea come from an earlier rootchanges, a shell and
awk script from 2015 that posted root zone changes to Slack. This one
is, mercifully, not written in awk.

## What it does so far

- **Polls.** Every fifteen minutes it asks four servers for the root
  SOA, over TCP: ICANN's transfer servers and the root servers, each
  by IPv4 and IPv6, those that answered last time first, each from a
  different operator where it can. A server that failed is left alone
  for a day before it is asked again. It never asks a resolver: the
  root SOA has a TTL of a day, so a resolver's answer can be a day old.
- **Fetches** a revision newer than any it holds: the zone file IANA
  publishes (https://www.internic.net/domain/root.zone) if that has
  caught up, or else by AXFR from a server whose own SOA has the new
  serial, never from one still serving a revision already held.
- **Checks** each one before keeping it: its ZONEMD (RFC 8976) must
  match, the DNSKEY RRset must be signed by a key that one of the root
  trust anchors names, and the ZONEMD must be signed by a key in it,
  with signatures that are current.
- **Keeps** it for ever, gzipped, byte for byte as received, in R2:
  `zones/YEAR/SERIAL.zone.gz` for a zone file, or `….axfr.gz` for the
  DNS messages of a transfer, each after its two-octet length. A
  revision that fails its checks is kept too, apart, and listed in
  the archive as a problem.
- **Says what changed** in each checked revision since the one before:
  one line per delegation that changed (TLDs added or removed, name
  servers, glue, DS) and one for the root zone's own records (keys, SOA
  fields, the root servers, ZONEMD). Signatures, NSEC and the serial change every time,
  and are counted rather than listed. The first revision in the
  archive is a baseline, not twenty thousand additions.

The site has five themes (decisions 0012 and 0013). The front page is the
Root Zone Museum seal, the share of each year's days held (a link to the
archive), and a gull for each theme, linking to its page;
`/llms.txt` signposts the same pages as Markdown text, for robots and
agents, and each theme's
page has a text twin at the same address with `.txt` added.

- `/archive`: how revisions are fetched and checked, coverage, with
  what is being back-filled and a link to `/coverage` for the detail,
  a link to `/sources`, the newest revisions with their files, how each server last
  answered, and recent problems.
- `/today`: the newest revision's TLDs by type, its DS records by
  algorithm and digest type, and the root zone's own keys.
- `/history`: the charts of how the root zone has changed, described below.
- `/events`: what happened, in a sentence each: a TLD added or
  removed, its name servers, glue or DS changed, it was signed or its
  DS algorithm changed; a key published, revoked or taken out of the
  root zone; a root server's address, the SOA's fields, the root zone's
  own name servers or its ZONEMD changed. Events are a log in time
  order (decision 0012), worked out from each revision by
  `src/events.ts`; the page lists our own fetches', since back-filled
  revisions are history, not news. A revision whose only changes are
  the serial, signatures or TTLs has none.
- `/compliance`: each revision checked against what governs the root
  zone, each check citing its reference (decision 0013): that the
  serial increases; that the root zone is delegation-only, every
  address below a zone cut is glue, and every root server has IPv4
  and IPv6 addresses; that its ZONEMD matches, every signature
  verifies, the KSK's and the ZSK's apart, and the NSEC chain is
  complete; that no TLD's DS records, nor the root zone's KSKs or
  ZSKs, use an algorithm or digest type the reference in force on the
  day says must not be used; that every glue address is one the DNS
  gave in the first lookup after the revision; and that every TLD
  delegated is in IANA's root zone database, fetched daily, and none
  it reserves is. A reference applies only from the date it took effect, so
  revisions from before RFC 8624 are not checked against it. Each check
  has a short name; the page draws every day from
  the first of last month to today, so that the last whole calendar
  month is always there: a row per check and a column per day, each
  day marked by the worst verdict among its revisions, and blank where
  none is held. A check
  that finds something inconsistent where the revision before did not
  is an event, and so is one consistent again.

Each revision has a page, `/SERIAL`, its
text, `/SERIAL.txt`, and every record added or removed, `/SERIAL.diff`.
The Atom feed `/feed` has each new revision's summary as it is fetched,
and `/tld/NAME/feed` one TLD's changes, each cut short where it runs long;
revisions back-filled from archives are history, and stay out of both.
`/coverage` shows which days the archive holds a
revision for, from the earliest to today, each shaded by its least
certain revision's confidence, and lists every gap; it names the sources
being back-filled, those with a copy filed in the last hour, and, for
the years before the first day whose ZONEMD checks, how many days no
source holds and how many only one does, where another source would help
most; `/coverage.txt` is the same as text. `/history` charts
how many TLDs the root zone has held, by IANA's types, and `/size` gives the
numbers day by day; then DNSSEC: the share of TLDs with a DS, and how
many have a DS of each algorithm and digest type, with the numbers at
`/dnssec` (those charts start on the first day the root zone was signed or
had a DS, and days with neither are gaps, not zeros); then the root zone's
own keys, a bar for each DNSKEY at the apex through its life, with every
key at `/keys`, starting likewise at the first signed root zone, with
unsigned days as gaps. Each of those three is a table, newest first for
the two by day, and the same table as text at `/size.txt`, `/dnssec.txt`
and `/keys.txt`. Days the archive holds no revision for are left blank
in every chart, not filled from the day before. The longest such gap, if
it is a month or more and a tenth of the chart's span, from its first
day to its last, is squeezed into a break in the time axis, so that the
days held get the room. `/sources` lists where the revisions come from,
with credit to those who kept them, how much of the root zone's history each
holds, and what its terms allow. Each revision's records can be
downloaded, those held with most confidence, headed by what they are
and which copies hold them, once a source whose terms allow derived
datasets holds them, with a sidecar in JSON saying how they were made
and why they are trusted; only our own fetches can be downloaded as
received. Confidence runs from 1 to 5, worked out by a written rule
from each copy's checks and the independent copies that agree with it
(decision 0014).

Older revisions come from archives others have kept, through an inbox:
`tools/import`, run by the Import workflow, puts a source's zones in
R2, and the Worker files a few each minute, checking each as well as
it can: ZONEMD and DNSSEC where there is a ZONEMD, every signature
where there is none, and nothing before the root zone was signed in July
2010. A source's revisions are held, unseen, until it is allowed.
`tools/import` reads two layouts so far: IANA's corpus, a file per
serial, and git histories of zone transfers, read version by version:
TLDR's, dig's output from each root server, and saveroot's, one file
from a server it does not name. One copy of each serial's records goes
up from each server, or from saveroot as a whole. saveroot also has a
BIND journal of the changes from 2005 to 2014, which `tools/journal.ts`
applies to IANA's copy of its first serial, rebuilding a zone for each
serial it reaches; those copies are second opinions, never preferred
to a copy received whole
([decision 0017](docs/decisions/0017-zones-rebuilt-from-a-journal.md)).
Each copy records
its source, the collection that holds it, and its data source, where
its bytes came from: a root server, IANA, or unknown
([decision 0008](docs/decisions/0008-collections-and-data-sources.md)).

What comes next, in order: back-filling from older archives;
webhooks; an MCP interface. The design and its reasons are in
[docs/decisions/0002-design.md](docs/decisions/0002-design.md).

E and F are not expected to answer: their addresses are on Cloudflare's
edge, where a Worker cannot reach them, because Cloudflare provides
additional infrastructure that supports them. E is run by NASA, F by
ISC. They stay on the list in case that changes.

## Problems and suggestions

Open an [issue](https://github.com/strandkip/rootchanges/issues) or a
pull request, or e-mail jabley@strandkip.nl.

## What is kept, and for how long

The archive holds the root zone and nothing else, and is kept for ever
([decision 0003](docs/decisions/0003-the-archive-is-kept-for-ever.md)):
at two or three revisions a day it grows by about 1 GB a year. Besides
that, D1 keeps one row per server (its last answer, overwritten) and
the newest 100 problems. What changed in each revision is kept as long
as the revision: in D1, a row in `changes` and a line in `tld_changes`
for each TLD that changed, and in R2, the full diff under
`derived/diffs/`, and each revision's records in canonical form,
under `canonical/`, so that copies of one serial can be compared
([decision 0006](docs/decisions/0006-copies-compared-by-content.md)).
All of that is worked out from the archive and can
be deleted and worked out again.

Some things cannot be worked out again, because they were seen at the
time, and they are kept for ever like the archive. These are the name
servers' addresses and origins, each with when it was first and last
seen
([decision 0011](docs/decisions/0011-name-servers-and-their-origins.md)),
and each lookup of a name server in the DNS with what it answered. At
about 5,900 names a day, the lookups grow by about 2 million rows and
150 MB a year. Each version of IANA's root zone database is kept as
received in R2 under `references/`, with the newest version's TLDs in
D1 ([decision 0013](docs/decisions/0013-compliance-checks.md)).

Nothing about visitors is kept: Workers Logs are off in
`wrangler.jsonc`.

## Building and testing

`make test` runs the tests with Node.js 22.6 or later and needs no
packages, so it runs on OpenBSD as well as Linux. ZONEMD and DNSSEC are
tested against RFC 8976's example zones; polling, against a small root
zone signed with keys made for each run; and a fuzzer throws mangled
DNS messages and master files at the parsers (`make fuzz` runs more).

The rest needs `npm ci` first, which installs wrangler and TypeScript:

    make check     # tests, type check, dry-run bundle
    make dev       # run it locally; /__scheduled runs a poll

[docs/setup.md](docs/setup.md) describes how to deploy it. Every push
to `main` that passes the tests is deployed.

## Licence

ISC; see [LICENCE](LICENCE). The code was written mostly with an AI
model (Claude, by Anthropic), and it is not settled whether copyright
applies to such code. Where it does, these are the terms, and where it
does not, nothing restricts its use: the end of LICENCE says so.

What the site makes of the root zone, its analysis and visualisations, is
under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/):
anyone may share and adapt it, crediting Joe Abley with a link to
https://rootchanges.org/. The root zone and the archived files are
not covered; each source's own terms apply. Where there is no
copyright, none is claimed. Every page says so.

The site's icon, the gull under a bell jar, and the front page's seal
and theme gulls, in `art/` and
`src/icons.data.ts`, is © Joe Abley, all rights reserved: see
[LICENCE.artwork](LICENCE.artwork).

`test/rfc8976` holds RFC 8976's example zones, which are IETF text
under BCP 78, not under LICENCE. The root zone itself is IANA's,
published for anyone to fetch.

This repository follows the
[Strandkip conventions](https://github.com/strandkip/conventions),
except where [docs/decisions](docs/decisions/) says otherwise.
