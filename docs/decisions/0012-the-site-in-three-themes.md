# 0012. The site is organised in three themes: the archive, visualisations of the root zone, and events

- **Status:** Accepted (Joe, 21 December 2026), addresses included
- **Amended:** 23 December 2026 (Joe). The front page no longer
  introduces the themes in sentences and small visualisations, as the
  Decision below says: it is the Root Zone Museum seal, and a gull and
  one word for each theme, linking to its page. The visualisations
  and the compliance strip are on the theme pages alone. Joe: "We
  don't need to explain every last little thing on the front page."
  The front page has no menu, since its gulls are one; every other
  page's menu is the same gulls, small and without words, the bell-jar
  gull for the front page and a box round the page's own theme.
  Between the seal and the gulls, the share of each year's days held,
  with no words, the whole of it a link to the archive.
- **Recorded:** 21 December 2026. Worded with "visualisations", and
  "root zone" where the zone is meant, at Joe's request the same day.

## Decision

The site is organised around three themes. The front page introduces
each in a few sentences, with one or two small visualisations and a link to
the theme's own page, which has the full explanations and data.

1. **The archive.** The collections, which overlap, each one
   documented; the copies as received, kept for ever; and the records
   derived for each serial, with their confidence. Its page holds what
   /sources, /coverage, the revision pages, the downloads and the
   methodology hold now, and the list of newest revisions, which leaves
   the front page.
2. **Visualisations of the root zone**, in two parts:
   - **today**: what the root zone looks like in its newest revision: its
     TLDs by type, DS and algorithms, and later who originates its name
     servers' addresses (decision 0011). Later still it may take a
     date, and show the root zone as it was that day, with today as the
     default;
   - **over time**: how it has changed: the size, DNSSEC and KSK
     charts, and later the name servers' origins.
3. **Events.** Changes worth telling people about, collected in one
   place and offered as a page that reads like a blog, an Atom feed
   and, later, webhooks. A revision whose only changes are signatures
   or the serial is not an event.

The themes' addresses are `/archive`, `/today`, `/history` and
`/events` (Joe, 21 December 2026), each with a `.txt` twin for robots,
and `llms.txt` follows the same three themes.

Compliance (decision 0013) became a theme of its own, at
`/compliance`, with the front page showing its last 30 days (Joe, 21
December 2026). Its events, a check that starts or stops finding
something inconsistent, go into the events log with the rest.

### Addresses already in use stay

Every address served now keeps working (Joe, 21 December 2026:
/sources and /coverage have been given to people). Pages that remain
become parts of a theme, under their present addresses: /sources and
/coverage under the archive; /size, /dnssec and /keys under history;
/SERIAL, its files, /feed and /tld/NAME/feed as they are. Any page
that stops existing on its own answers with a permanent redirect to
where its content went.

### Events are derived data

Events are worked out from each revision's changes by a classifier,
into a table in D1 that can be rebuilt like the rest. Kinds to start
with: a TLD added or removed; a TLD's NS, glue or DS changed; a TLD's
DS algorithm changed; an apex DNSKEY added or removed (a ZSK or KSK
roll); a root server's address changed. A revision may give several
events, one for each kind and TLD it touches. They are worked out with
the revision's changes and kept per revision, so working a revision
out again replaces its events rather than adding to them. The events
page, the feed and webhooks all read that table, so they cannot
disagree.

Each event records when it happened (its revision) and when
rootchanges learnt of it. Events from back-filled revisions are part
of the history but are never pushed as news: not in the feed's newest
entries, nor sent to webhooks.

An event may carry an annotation worked out from the table itself,
such as "the third ZSK introduced this year; the last was 2 October":
a template per kind, with nothing that is not in the archive.

Note (Joe, 21 December 2026, while building step 2): events are a log
in time order, not keyed by serial. Each has the time it happened, a
source, and the serial that is its evidence only where there is one,
so that observations that are not revisions (name servers' addresses
and origin AS, TLDs' CDS, CDNSKEY and CSYNC records) can join the log
later. Events from the root zone are still replaced, by source and
serial, when their revision is worked out again. An event has two
times, which may be years apart (Joe): when it happened, and when
rootchanges learnt of it. For the root zone's, the first is the
revision's (its fetch, or its date in the archive it came from) and
the second when its first copy was filed here, where that is known. Events say
what happened in plain words, concisely: "a new ZSK was published",
never "the apex changed", which is a namespace word for a name that
did not change.

### The order of the work

1. The theme pages and the front page, mostly moving what exists, with
   small visualisations on the front page and the full ones on the theme
   pages.
2. The events table and its classifier.
3. The events page, and a feed built from events.
4. Annotations.
5. Webhooks.

A feed that readers cannot subscribe to helps no one. On 20 December
2026 Reeder and Feedbin refused /feed and /tld/com/feed, which are
valid Atom and answer quickly from elsewhere; the cause is not known.
It is to be found before events lean on a feed.

## Reason

The site grew page by page, and the front page now carries everything
at full size (683 KB on 20 December 2026). Three themes match what the
site is for: keeping the root zone's history faithfully, showing what it
looks like and how it changed, and saying when something worth knowing
happens. Making events a table of their own, rather than a view of
revisions, lets the page, the feed and webhooks share one definition of
what is worth telling, and keeps back-filled history out of the news.
