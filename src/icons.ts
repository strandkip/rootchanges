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

/*
 * The site's icon (the gull under a bell jar, art/): the paths it is
 * served at, and the links to it for every page's head; and the front
 * page's seal and theme gulls, at /art/NAME.svg. The drawing
 * itself is in src/icons.data.ts, made from art/ by tools/icons.ts, and
 * is not under the licence above: see LICENCE.artwork.
 */

import { ICON_DATA } from "./icons.data.ts";

function fromBase64(s: string): Uint8Array {
	const bin = atob(s);
	const out = new Uint8Array(bin.length);
	for (let i = 0; i < bin.length; i++)
		out[i] = bin.charCodeAt(i);
	return out;
}

/*
 * What is served, by path, with its type: the icon, and the front
 * page's drawings under /art/.
 */
export const ICONS: Record<string, { type: string; body: Uint8Array |
    string }> = {
	...Object.fromEntries(Object.entries(ICON_DATA.art).map(([name,
	    svg]) => [`/art/${name}.svg`, { type: "image/svg+xml",
	    body: svg }])),
	"/favicon.svg": { type: "image/svg+xml", body: ICON_DATA.svg },
	"/favicon.ico": { type: "image/x-icon",
	    body: fromBase64(ICON_DATA.ico) },
	"/apple-touch-icon.png": { type: "image/png",
	    body: fromBase64(ICON_DATA.png180) },
};

/*
 * The answer to a request for an icon, or null if the path is not one:
 * a HEAD as its GET would be, without the body. h makes the site's
 * usual headers for a type.
 */
export function iconResponse(path: string, head: boolean,
    h: (type: string) => Headers): Response | null {
	const icon = ICONS[path];
	if (icon === undefined)
		return null;
	const headers = h(icon.type);
	headers.set("cache-control", "max-age=86400");
	return new Response(head ? null : icon.body, { headers });
}

/* The address the feeds give as their icon and logo. */
export const FEED_ICON = "/apple-touch-icon.png";

/* The links to put in every page's head. */
export const ICON_LINKS = `<link rel="icon" href="/favicon.svg" ` +
    `type="image/svg+xml">
<link rel="icon" href="/favicon.ico" sizes="32x32">
<link rel="apple-touch-icon" href="/apple-touch-icon.png">`;
