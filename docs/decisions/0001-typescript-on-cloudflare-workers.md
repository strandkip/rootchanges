# 0001. TypeScript on Cloudflare Workers

- **Status:** Accepted (Joe, 19 December 2026, in asking for it)
- **Recorded:** 19 December 2026

## Decision

rootchanges is written in TypeScript and runs on Cloudflare Workers, on
the maintainer's Workers Paid account, with R2 for the archive and D1
for its index. It is deployed with wrangler from GitHub Actions, as
korimako, kereru and whēkau are.

## Reason

As for korimako (its decision 0001): this is a hosted service with no
machine to look after, and the maintainer asked for Workers. Workers
can make the TCP connections to port 53 that AXFR and SOA queries need
(`connect()`), run on a schedule (Cron Triggers), and keep large
objects cheaply (R2, which charges nothing for reads out).

The parts of the conventions that still apply are kept: the ISC licence
in every source file, the disclosure, `make test`, POSIX make, and no
GNU extensions in the Makefile.
