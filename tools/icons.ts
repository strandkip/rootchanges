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
 * Builds src/icons.data.ts from the icon in art/: `make icons`. The SVG
 * goes in as text, the 180-pixel PNG as it is, and the 32-pixel PNG
 * wrapped in an ICO, for browsers that ask for /favicon.ico. A test
 * holds the module to the files.
 */

import { readFileSync } from "node:fs";

/* A PNG in an ICO, as every browser since Windows Vista reads one. */
export function ico(size: number, png: Buffer): Buffer {
	const head = Buffer.alloc(22);
	head.writeUInt16LE(1, 2);	/* an icon */
	head.writeUInt16LE(1, 4);	/* one image */
	head[6] = size;
	head[7] = size;
	head.writeUInt16LE(1, 10);	/* colour planes */
	head.writeUInt16LE(32, 12);	/* bits per pixel */
	head.writeUInt32LE(png.length, 14);
	head.writeUInt32LE(22, 18);	/* where the image starts */
	return Buffer.concat([head, png]);
}

/* An SVG as served: without its comments, which are for its drawers. */
export function served(svg: string): string {
	return svg.replace(/[ \t]*<!--[\s\S]*?-->\n?/g, "");
}

export function render(dir = "art"): string {
	const file = (name: string) => readFileSync(`${dir}/${name}`);
	return `/*
 * Copyright (c) 2026 Joe Abley. All rights reserved.
 *
 * The gull under a bell jar, the site's icon, from art/: not under the
 * ISC licence. See LICENCE.artwork.
 *
 * Made by tools/icons.ts from art/: do not edit it by hand.
 */

export const ICON_DATA = {
	svg: ${JSON.stringify(served(file("rootchanges-avatar.svg")
	    .toString("utf8")))},
	png180: "${file("rootchanges-avatar-180.png").toString("base64")}",
	ico: "${ico(32, file("rootchanges-avatar-32.png")).toString("base64")}",
};
`;
}

if (process.argv[1]?.endsWith("tools/icons.ts"))
	process.stdout.write(render(process.argv[2]));
