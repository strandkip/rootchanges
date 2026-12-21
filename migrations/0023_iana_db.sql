-- IANA's root zone database (decision 0013, group 4; Joe, 21 December
-- 2026): each version fetched, kept as received in R2 under object,
-- and the newest version's TLDs, for the compliance checks. Asked for
-- at most once a day; iana_asked holds when, and what went wrong:
-- "no answer yet" while asking, NULL once answered.
CREATE TABLE iana_db (
	generated INTEGER PRIMARY KEY,	-- when IANA generated it, ms
	fetched_at INTEGER NOT NULL,
	object TEXT NOT NULL,
	tlds INTEGER NOT NULL
);
CREATE TABLE iana_tlds (
	name TEXT PRIMARY KEY,		-- an A-label, lower case, no dot
	status TEXT NOT NULL,		-- active, retired, reserved, eligible
	type TEXT NOT NULL
);
CREATE TABLE iana_asked (
	id INTEGER PRIMARY KEY CHECK (id = 1),
	at INTEGER NOT NULL,
	error TEXT
);
