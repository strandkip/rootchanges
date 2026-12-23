/*
 * Copyright (c) 2026 Joe Abley
 *
 * Permission to use, copy, modify, and distribute this software for any
 * purpose with or without fee is hereby granted, provided that the above
 * copyright notice and this permission notice appear in all copies.
 *
 * THE SOFTWARE IS PROVIDED "AS IS" AND THE AUTHOR DISCLAIMS ALL WARRANTIES
 * WITH REGARD TO THIS SOFTWARE INCLUDING ALL IMPLIED WARRANTIES OF
 * MERCHANTABILITY AND FITNESS. IN NO EVENT SHALL THE AUTHOR BE LIABLE FOR
 * ANY SPECIAL, DIRECT, INDIRECT, OR CONSEQUENTIAL DAMAGES OR ANY DAMAGES
 * WHATSOEVER RESULTING FROM LOSS OF USE, DATA OR PROFITS, WHETHER IN AN
 * ACTION OF CONTRACT, NEGLIGENCE OR OTHER TORTIOUS ACTION, ARISING OUT OF
 * OR IN CONNECTION WITH THE USE OR PERFORMANCE OF THIS SOFTWARE.
 *
 * Where any part of this software is not protected by copyright, the
 * author claims no rights in it, and anyone may use, copy, modify and
 * distribute it for any purpose without restriction. The disclaimer
 * above applies to it too.
 */

/* Made by tools/notes.ts from notes/: do not edit it by hand. */

import { type Note } from "./notes.ts";

export const NOTES: Note[] = [
	{
		"id": "rootchanges-begins",
		"title": "rootchanges begins",
		"author": "Joe Abley",
		"written": "2026-12-23",
		"revised": null,
		"about": [
			{
				"kind": "span",
				"from": "2026-12-19",
				"to": "2026-12-19"
			}
		],
		"links": [
			{
				"url": "https://github.com/strandkip/rootchanges",
				"title": "The code, and these notes, on GitHub"
			},
			{
				"url": "https://rootchanges.org/sources",
				"title": "Where the archive's older revisions come from"
			}
		],
		"body": [
			"On 19 December 2026 rootchanges fetched its first revision of the root zone for itself, serial 2026121900, from the copy IANA publishes at internic.net, and checked it: its ZONEMD digest matched, and its signatures verified against the root zone's trust anchors. Since then it has asked the root servers every fifteen minutes whether there is a newer revision, and fetched each one it found, keeping the bytes exactly as received.",
			"In the days since, it has learnt to say what changed between one revision and the next, a line for each delegation; to tell the events worth telling people about from the revisions that only re-sign the zone; to check each revision against the RFCs and IANA registries that govern it, saying whose data each check looks at; and to draw the root zone's size, its DNSSEC and its keys over time. Behind all that, the archive is being filled from collections others have kept, back to 1999, each copy graded by how far it can be trusted. This is the first note; others will mark the moments in the root zone's history worth remembering."
		]
	}
];
