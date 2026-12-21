-- Each lookup of a name server in the DNS, with what it answered
-- (decision 0011), so that each revision's glue can be compared with
-- the first lookup after it (decision 0013; Joe, 21 December 2026).
-- ns_addresses keeps only when each address was first and last seen,
-- which cannot say what one lookup gave. answered is 1 when both
-- queries had an answer, NOERROR or NXDOMAIN, and 0 when either failed;
-- addresses is a JSON list, sorted. Kept for ever, like the archive,
-- since it cannot be worked out again (README, "What is kept").
CREATE TABLE dns_lookups (
	name TEXT NOT NULL,
	at INTEGER NOT NULL,
	answered INTEGER NOT NULL,
	addresses TEXT NOT NULL,
	PRIMARY KEY (name, at)
);
CREATE INDEX dns_lookups_at ON dns_lookups (at);
