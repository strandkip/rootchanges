# Notes

Words of a person's own about something in the root zone, with links,
shown beside it on rootchanges.org: on the revision's page, on the
events page, in the feeds, and all together at /notes (decision 0015).
They are under the site's licence, CC BY 4.0, like the rest of its
analysis.

Each note is a file here, `NAME.md`, its name lower-case letters,
digits and hyphens. After adding or changing one, run `make notes`, and
commit the note and `src/notes.data.ts` together: the tests fail if
they disagree, and if a note does not parse.

    ---
    title: The first ZONEMD record
    author: A. N. Author
    written: 2026-12-23
    about: event 2023120600 zonemd .
    link: https://www.rfc-editor.org/rfc/rfc8976 RFC 8976, Message Digest for DNS Zones
    ---
    The root zone carried a ZONEMD record from ...

    A second paragraph.

The header is one `key: value` a line:

- `title`, `author` and `written` (YYYY-MM-DD): one each, needed.
- `revised` (YYYY-MM-DD): when it last changed in substance. It moves
  the feed entries that show it, so readers see the change.
- `about`: what it is about, one or more of
  - `event SERIAL KIND TLD`: one event, as a revision's events have
    it. KIND is one of `tld-added`, `tld-removed`, `ns`, `glue`,
    `signed`, `unsigned`, `ds-algorithm`, `ds`, `key-added`,
    `key-removed`, `key-revoked`, `root-servers`, `root-addresses`,
    `soa`, `zonemd`, `compliance`; TLD has no dots, or is `.` for the
    root zone's own records.
  - `tld NAME`: every event at a TLD.
  - `tld NAME from DATE to DATE`: its events between two dates,
    inclusive.
  - `from DATE to DATE`, or `on DATE`: every revision in those days.
- `link: URL TITLE`: an https link, and the words it is shown as.

A note about an event or a TLD is shown with that event: on the
revision's page, on the events page, and in the feeds. A note about
dates alone is shown on the pages of the revisions in them, but not in
the events page or the feeds, where it would repeat under every entry.
/notes lists them all, by the earliest thing each is about, newest
first.

Then the words: paragraphs, separated by blank lines. An https address
becomes a link, and so does `[words](https://...)`; nothing else is
markup.

A note about an event no revision held, or not yet worked out, is
listed at /notes as matching nothing yet, so a mistyped serial shows
rather than vanishing.
