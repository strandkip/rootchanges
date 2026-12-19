-- The numbers behind the pictures, one row per checked revision
-- (src/stats.ts). Worked out from the archive with the changes, and
-- can be deleted and worked out again in the same way.

CREATE TABLE stats (
	serial INTEGER PRIMARY KEY,
	tlds INTEGER NOT NULL,		-- delegations
	cc INTEGER NOT NULL,		-- by IANA's types: Country Code,
	generic INTEGER NOT NULL,	-- Generic,
	special INTEGER NOT NULL,	-- Special Use
	test INTEGER NOT NULL,		-- and Test
	idn INTEGER NOT NULL,		-- xn-- TLDs, of any type
	signed INTEGER NOT NULL,	-- TLDs with a DS
	algorithms TEXT NOT NULL,	-- JSON: TLDs with a DS of each algorithm
	digests TEXT NOT NULL		-- JSON: and of each digest type
);
