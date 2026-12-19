-- What changed in each checked revision, against the one before it.
-- All of it is worked out from the archive in R2, and can be deleted
-- and worked out again: delete a row and the next scheduled run
-- redoes it.

CREATE TABLE changes (
	serial INTEGER PRIMARY KEY,
	previous INTEGER,		-- null for the first in the archive
	fetched_at INTEGER NOT NULL,
	computed_at INTEGER NOT NULL,	-- milliseconds since 1970
	tlds INTEGER NOT NULL,		-- delegations in this revision
	changed INTEGER NOT NULL,	-- delegations changed
	apex INTEGER NOT NULL,		-- 1 if the apex changed
	added INTEGER NOT NULL,		-- records added, all types
	removed INTEGER NOT NULL,
	rrsig_added INTEGER NOT NULL,
	rrsig_removed INTEGER NOT NULL,
	nsec_added INTEGER NOT NULL,
	nsec_removed INTEGER NOT NULL,
	summary TEXT NOT NULL,		-- the text summary
	error TEXT			-- why it could not be worked out
);

-- One line per delegation that changed in a revision, and one for the
-- apex, whose tld is ".".
CREATE TABLE tld_changes (
	tld TEXT NOT NULL,
	serial INTEGER NOT NULL,
	ord INTEGER NOT NULL,		-- its place in the summary
	text TEXT NOT NULL,
	PRIMARY KEY (tld, serial)
);
CREATE INDEX tld_changes_serial ON tld_changes (serial, ord);
