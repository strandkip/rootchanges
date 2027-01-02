-- Whether there may be a revision to work out again: pending() in
-- src/store.ts reads every revision to find one, so it looks only when one
-- of these has happened since it last looked and found none, or an hour has
-- passed. The triggers count whatever can make one pending, whoever does
-- it, a hand at the D1 console and a later migration included.
CREATE TABLE look (
	id INTEGER PRIMARY KEY CHECK (id = 1),
	changes INTEGER NOT NULL,	-- how many there have been
	seen INTEGER NOT NULL,		-- as many as the last look knew of
	looked_at INTEGER NOT NULL	-- and when, in milliseconds since 1970
);
INSERT INTO look (id, changes, seen, looked_at) VALUES (1, 1, 0, 0);

CREATE TRIGGER look_filed AFTER INSERT ON revisions BEGIN
	UPDATE look SET changes = changes + 1;
END;
CREATE TRIGGER look_quarantined AFTER UPDATE OF quarantined ON revisions
BEGIN
	UPDATE look SET changes = changes + 1;
END;
CREATE TRIGGER look_changes_deleted AFTER DELETE ON changes BEGIN
	UPDATE look SET changes = changes + 1;
END;
CREATE TRIGGER look_changes_cleared
    AFTER UPDATE OF events, compliance, error ON changes
    WHEN NEW.events IS NULL OR NEW.compliance IS NULL OR
    NEW.error IS NOT OLD.error BEGIN
	UPDATE look SET changes = changes + 1;
END;
CREATE TRIGGER look_stats_deleted AFTER DELETE ON stats BEGIN
	UPDATE look SET changes = changes + 1;
END;
CREATE TRIGGER look_stats_cleared AFTER UPDATE OF keys ON stats
    WHEN NEW.keys IS NULL BEGIN
	UPDATE look SET changes = changes + 1;
END;
CREATE TRIGGER look_source AFTER UPDATE OF usable ON sources BEGIN
	UPDATE look SET changes = changes + 1;
END;
CREATE TRIGGER look_source_new AFTER INSERT ON sources BEGIN
	UPDATE look SET changes = changes + 1;
END;
-- The last of a revision's own lookups: its glue can be checked.
CREATE TRIGGER look_looked_up AFTER DELETE ON ns_due
    WHEN NOT EXISTS (SELECT 1 FROM ns_due WHERE serial = OLD.serial) BEGIN
	UPDATE look SET changes = changes + 1;
END;
