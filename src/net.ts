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
 * The network, on Workers: TCP to port 53 with connect(), and fetch()
 * for the zone file. The only file that imports cloudflare:sockets, so
 * the tests never load it.
 */

import { connect } from "cloudflare:sockets";
import { MAX_ZONE, type Net, ZONE_URL } from "./poll.ts";
import { AXFR, Axfr, SOA, WireError, encodeQuery, soaFromAnswer }
    from "./wire.ts";

const SOA_TIMEOUT_MS = 5_000;
const AXFR_TIMEOUT_MS = 120_000;
const HTTP_TIMEOUT_MS = 60_000;

function randomId(): number {
	return crypto.getRandomValues(new Uint16Array(1))[0];
}

/*
 * Sends one query over TCP and hands each message of the answer to
 * take(), until take() says it has all it wants. Returns the messages
 * as received, each with its two-octet length.
 */
async function exchange(address: string, query: Uint8Array,
    timeoutMs: number, take: (msg: Uint8Array) => boolean):
    Promise<Uint8Array> {
	const hostname = address.includes(":") ? `[${address}]` : address;
	const socket = connect({ hostname, port: 53 },
	    { secureTransport: "off", allowHalfOpen: false });
	let timer: ReturnType<typeof setTimeout> | undefined;
	const work = (async () => {
		await socket.opened;
		const framed = new Uint8Array(query.length + 2);
		framed[0] = query.length >> 8;
		framed[1] = query.length & 0xff;
		framed.set(query, 2);
		const writer = socket.writable.getWriter();
		await writer.write(framed);
		writer.releaseLock();
		const reader = socket.readable.getReader();
		const chunks: Uint8Array[] = [];
		let total = 0;
		let buf = new Uint8Array(0);
		for (;;) {
			while (buf.length >= 2) {
				const want = ((buf[0] << 8) | buf[1]) + 2;
				if (buf.length < want)
					break;
				const framedMsg = buf.slice(0, want);
				chunks.push(framedMsg);
				total += want;
				buf = buf.slice(want);
				if (take(framedMsg.subarray(2))) {
					const out = new Uint8Array(total);
					let p = 0;
					for (const c of chunks) {
						out.set(c, p);
						p += c.length;
					}
					return out;
				}
			}
			const { value, done } = await reader.read();
			if (done)
				throw new WireError("the server closed the connection " +
				    "before the answer was complete");
			const next = new Uint8Array(buf.length + value.length);
			next.set(buf);
			next.set(value, buf.length);
			buf = next;
			if (total + buf.length > MAX_ZONE)
				throw new WireError("the answer is too big");
		}
	})();
	const timeout = new Promise<never>((_, reject) => {
		timer = setTimeout(() => reject(new WireError(
		    `no complete answer in ${timeoutMs / 1000} seconds`)),
		    timeoutMs);
	});
	try {
		return await Promise.race([work, timeout]);
	} finally {
		clearTimeout(timer);
		work.catch(() => {});
		socket.close().catch(() => {});
	}
}

export const workersNet: Net = {
	async soa(address: string): Promise<number> {
		const id = randomId();
		let serial = 0;
		await exchange(address, encodeQuery(id, SOA), SOA_TIMEOUT_MS,
		    (msg) => {
			serial = soaFromAnswer(msg, id);
			return true;
		});
		return serial;
	},

	async axfr(address: string) {
		const id = randomId();
		const x = new Axfr(id);
		const wire = await exchange(address, encodeQuery(id, AXFR),
		    AXFR_TIMEOUT_MS, (msg) => {
			x.add(msg);
			return x.done();
		});
		return { rrs: x.records(), wire };
	},

	async zoneFile(): Promise<Uint8Array> {
		const res = await fetch(ZONE_URL, {
			signal: AbortSignal.timeout(HTTP_TIMEOUT_MS),
			headers: { "user-agent": "rootchanges" },
		});
		if (res.status !== 200)
			throw new Error(`HTTP ${res.status}`);
		const len = Number(res.headers.get("content-length") ?? "0");
		if (len > MAX_ZONE)
			throw new Error("the zone file is too big");
		const body = new Uint8Array(await res.arrayBuffer());
		if (body.length > MAX_ZONE)
			throw new Error("the zone file is too big");
		return body;
	},
};
