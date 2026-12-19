-- The index of the archive. R2 holds the revisions themselves; this
-- says what each is and where it came from, and can be rebuilt from
-- R2's object metadata.

CREATE TABLE revisions (
	serial INTEGER NOT NULL,
	sha256 TEXT NOT NULL,
	kind TEXT NOT NULL,		-- "zone" (a master file) or "axfr"
	source TEXT NOT NULL,
	fetched_at INTEGER NOT NULL,	-- milliseconds since 1970
	size INTEGER NOT NULL,
	verified INTEGER NOT NULL,	-- 1 if ZONEMD and DNSSEC both checked
	detail TEXT NOT NULL,
	zonemd TEXT,
	anchor INTEGER,
	provenance TEXT NOT NULL,
	object TEXT NOT NULL,		-- the R2 key
	quarantined INTEGER NOT NULL,	-- 1 if it failed its checks
	PRIMARY KEY (serial, sha256)
);

-- What each server address last did.
CREATE TABLE servers (
	address TEXT PRIMARY KEY,
	last_ok INTEGER,
	last_fail INTEGER,
	last_error TEXT,
	last_serial INTEGER
);

-- The most recent problems, for the front page: at most 100 are kept.
CREATE TABLE problems (
	id INTEGER PRIMARY KEY AUTOINCREMENT,
	at INTEGER NOT NULL,
	text TEXT NOT NULL
);
