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
 * Reads every note in notes/ into src/notes.data.ts, which the Worker
 * is built with: `make notes`. A test holds the module to the files,
 * so a note added without it fails CI rather than going missing, and a
 * note that does not parse stops the build, saying where.
 */

import { readdirSync, readFileSync } from "node:fs";
import { type Note, NoteError, parseNote } from "../src/notes.ts";

/* Every note in a directory, by file name. */
export function readNotes(dir: string): Note[] {
	return readdirSync(dir).filter((f) => f.endsWith(".md") &&
	    f !== "README.md").sort().map((f) => parseNote(`notes/${f}`,
	    readFileSync(`${dir}/${f}`, "utf8")));
}

export function render(notes: Note[]): string {
	const header = readFileSync(new URL(import.meta.url), "utf8")
	    .split("\n").slice(0, 20).join("\n");
	return `${header}

/* Made by tools/notes.ts from notes/: do not edit it by hand. */

import { type Note } from "./notes.ts";

export const NOTES: Note[] = ${JSON.stringify(notes, null, "\t")};
`;
}

if (process.argv[1]?.endsWith("tools/notes.ts")) {
	try {
		process.stdout.write(render(readNotes(process.argv[2] ??
		    "notes")));
	} catch (e) {
		if (!(e instanceof NoteError))
			throw e;
		process.stderr.write(`notes: ${e.message}\n`);
		process.exit(1);
	}
}
