-- The numbers behind the pictures, one row per checked revision
-- (src/stats.ts). Worked out from the archive with the changes, and
-- can be deleted and worked out again in the same way.

CREATE TABLE stats (
	serial INTEGER PRIMARY KEY,
	tlds INTEGER NOT NULL,		-- delegations
	cc INTEGER NOT NULL,		-- two-letter TLDs
	legacy INTEGER NOT NULL,	-- gTLDs from before the 2012 round
	gtld INTEGER NOT NULL,		-- the other gTLDs
	idn INTEGER NOT NULL,		-- xn-- TLDs
	signed INTEGER NOT NULL,	-- TLDs with a DS
	algorithms TEXT NOT NULL,	-- JSON: TLDs with a DS of each algorithm
	digests TEXT NOT NULL		-- JSON: and of each digest type
);
