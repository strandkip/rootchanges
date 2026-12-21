-- Each revision we fetch has its name servers looked up straight after
-- (Joe, 21 December 2026), so that its glue is compared with the DNS
-- as it was then, name by name, rather than with whatever lookup of
-- the daily round fell within two days after it. ns_due holds the
-- names still to be looked up for a revision; a lookup made for one
-- carries its serial in dns_lookups. Lookups from the daily round have
-- none, and serve revisions from before, by the window as until now.
CREATE TABLE ns_due (
	serial INTEGER NOT NULL,
	name TEXT NOT NULL,		-- lower case, no final dot
	PRIMARY KEY (serial, name)
);
ALTER TABLE dns_lookups ADD COLUMN serial INTEGER;
CREATE INDEX dns_lookups_serial ON dns_lookups (serial);

-- The newest recorded revision, if we fetched it, is looked up for at
-- once, rather than waiting for the next fetch. If it came from an
-- archive, nothing is queued: ns_names.last_serial then names that
-- revision, so an earlier fetch's names cannot be told apart, and the
-- next fetch queues its own.
INSERT OR IGNORE INTO ns_due (serial, name) SELECT n.last_serial, n.name
    FROM ns_names n WHERE n.last_serial = (SELECT max(serial) FROM
    ns_recorded) AND EXISTS (SELECT 1 FROM revisions r WHERE r.serial =
    n.last_serial AND r.origin = 'rootchanges');
