# 0004. Tests on plain Node.js, so they run on OpenBSD

- **Status:** Accepted
- **Recorded:** 19 December 2026

## Decision

`make test` runs the tests with Node.js's own test runner and its type
stripping, with no packages installed, as korimako's and whēkau's do.
The network and the archive are passed in to the code that uses them,
and the tests stand in for both (`test/helpers.ts`): a small root zone
signed on the spot with keys made for the test, a network that serves
what it is told, and an archive in memory. Only `src/index.ts`,
`src/net.ts` and `src/store.ts` touch the Workers runtime, and the
tests load only `store.ts`'s pure parts.

ZONEMD and DNSSEC are tested against RFC 8976's own example zones, kept
in `test/rfc8976` as the RFC prints them, uri.arpa's real signatures
included. Where code here was not written against a published example,
the tests were checked by breaking the code on purpose.

`make check`, after `npm ci`, adds the type check and a dry-run bundle.

## Reason

The conventions (0007) want the tests to run on Linux and on OpenBSD.
wrangler's runtime has no OpenBSD build. Since there is no C here to
run under ASan, the conventions' fuzzing rule is met by
`test/fuzz.test.ts`, which throws mangled DNS messages and master files
at the parsers and holds them to throwing only their own errors.

CI runs the tests on Linux only: GitHub has no hosted OpenBSD runners.
