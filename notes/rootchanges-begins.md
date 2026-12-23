---
title: rootchanges begins
author: Joe Abley
written: 2026-12-23
about: on 2026-12-19
link: https://github.com/strandkip/rootchanges The code, and these notes, on GitHub
link: https://rootchanges.org/sources Where the archive's older revisions come from
---
On 19 December 2026 rootchanges fetched its first revision of the root
zone for itself, serial 2026121900, from the copy IANA publishes at
internic.net, and checked it: its ZONEMD digest matched, and its
signatures verified against the root zone's trust anchors. Since then
it has asked the root servers every fifteen minutes whether there is a
newer revision, and fetched each one it found, keeping the bytes
exactly as received.

In the days since, it has learnt to say what changed between one
revision and the next, a line for each delegation; to tell the events
worth telling people about from the revisions that only re-sign the
zone; to check each revision against the RFCs and IANA registries that
govern it, saying whose data each check looks at; and to draw the root
zone's size, its DNSSEC and its keys over time. Behind all that, the
archive is being filled from collections others have kept, back to
1999, each copy graded by how far it can be trusted. This is the first
note; others will mark the moments in the root zone's history worth
remembering.
