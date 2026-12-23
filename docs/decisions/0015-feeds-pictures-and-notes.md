# 0015. Feed entries are written for people, show the history behind a change, and can carry notes

- **Status:** Accepted (Joe, 23 December 2026)
- **Recorded:** 23 December 2026
- **Adds to:** decision 0012 (events and their annotations)
- **Built:** 1, in pull request 59; 2, in pull request 60; 3, in pull
  request 63, with every related chart, first, in pull request 67; 4,
  in pull request 62

## Context

The Atom feeds carried each revision's summary as plain text. Readers
run its lines together into one block. The feeds also had an entry for
every revision, including the ones that only re-signed the zone, and
those are of no interest to a person. Joe asked for entries in
paragraphs, for the uninteresting revisions to be left out, and for an
entry to show the visualisation that puts its change in context. He
also asked for a way to attach words of his own, and links, to an
event: notes that belong to the history, not to the feed.

## Decision

1. **Entries are HTML.** Each entry's content is `type="html"`. Its
   summary keeps its shape: each sentence is a paragraph, the list of
   delegations is a list, and the site's own addresses are links.
   Nothing else in a summary becomes markup.
2. **The feed carries events.** `/feed` has an entry only for a
   revision with at least one event (decision 0012). A revision that
   changed only its serial, signatures, NSEC records or ZONEMD has
   none. Such revisions keep their pages, and no entry's ID changes.
3. **Entries show their history.** An entry whose events have a
   visualisation includes it, drawn as it was at that revision: a TLD
   added or removed gets the number of TLDs over time; a KSK, the keys
   chart; a DS change, the DS share; a ZSK, a chart of the ZSKs over
   the six months before. Readers do not run SVG in a feed, and some
   fetch images through proxies that may refuse it. So each picture is
   made once, as PNG, by Cloudflare's Browser Run (Cloudflare Images
   does not rasterise SVG), and kept in R2 under `derived/`, named by
   its serial, so that an old entry's picture never changes. Browser
   Run is called through the Worker's browser binding, which needs no
   API token and adds no dependency (this said `fetch` and a token
   when agreed; the binding's quick actions, from May 2026, replace
   both). A picture is drawn the first time it is asked for, and only
   if one of `/feed`'s revisions carries it, so no request can spend
   browser time on anything else. A key event gets the KSK or ZSK
   picture by which of the root zone's keys changed from the revision
   before. Back-filled revisions are never
   posted (decision 0012), so they never need a picture.
   Since 23 December 2026 (Joe), an entry carries every visualisation
   that relates to any of its events, and they come first, before its
   text: a DS change (a TLD signed, unsigned, its DS changed or its
   algorithms) gets all three DS charts, the share and the TLDs by
   algorithm and by digest type; a compliance event gets the strip of
   every check's verdicts over the month to that revision (a month,
   not the compliance page's two, to fit the picture).
4. **Notes.** A note is Joe's words, with titled https links, attached
   to an event, to a TLD, to a TLD over a span of dates, or to a span
   of dates alone. It is attached by those natural keys (serial, kind
   of event and its subject; TLD; dates), never by a row in `events`,
   which is worked out and can be rebuilt. Notes are published
   writing, so they live in this repository, one file each under
   `notes/`, and git keeps their history: every change to a note is a
   public, dated diff, and its page links to it. They are built into
   the Worker when it is deployed, as `src/tlds.ts` is, so the site has
   no way of writing them, and nothing behind Access. The tests check
   each note against its schema before it is deployed. Ease of writing a note is not a consideration (Joe,
   23 December 2026); a form that commits notes could be added later
   without changing where they live.
   They are shown with what they are attached to (the revision's page,
   the events page, a TLD's feed) and in the feed entry, and all
   together at `/notes`. A note about dates alone is shown on its
   revisions' pages and at `/notes`, but not on the events page or in
   the feeds, where it would repeat under every entry in its span. Editing a note changes its entry's `updated`
   time, if its `revised` date is moved. Notes are the site's own
   work, under CC BY 4.0 (decision 0009). A note naming an event that
   nothing held matches is not dropped: `/notes` lists it as matching
   nothing yet. (This said "listed among the site's problems" when
   agreed; those are what a run of the Worker met, kept in D1, and a
   note is neither, so it is flagged where every note is listed.)

## Consequences

- Feeds are larger: markup roughly doubles a long entry, which is
  still cut at `SUMMARY_MAX` characters of its text.
- Pictures in posts need the browser binding in `wrangler.jsonc`, and
  no token. Workers Paid includes ten browser hours a month, far more than a few
  pictures a day need.
- The curated list of notable moments in the root zone's history
  (the first DS, the first AAAA, each KSK rollover) becomes a set of
  notes, some attached to a date alone.
