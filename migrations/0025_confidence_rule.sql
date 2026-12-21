-- Confidence worked out from evidence by a written rule (decision
-- 0014): agreeing is how many independent copies hold a copy's
-- records, and graded the version of the rule that graded it. Every
-- copy is graded from its own checks here, as if alone, which can only
-- understate it, and the scheduled runs grade each serial again by the
-- rule, newest first, counting the copies that agree. Only copies from
-- usable sources vouch for others, so when a source becomes usable, or
-- stops being, every serial it holds is graded again, by the trigger.
ALTER TABLE revisions ADD COLUMN agreeing INTEGER NOT NULL DEFAULT 1;
ALTER TABLE revisions ADD COLUMN graded INTEGER NOT NULL DEFAULT 0;
UPDATE revisions SET agreeing = CASE quarantined WHEN 1 THEN 0 ELSE 1 END,
    confidence = CASE WHEN quarantined = 1 THEN 1 WHEN checks = 2 THEN 5
    WHEN checks = 1 THEN 3 ELSE 1 END, graded = 0;
CREATE INDEX revisions_graded ON revisions (graded, serial);
CREATE TRIGGER sources_usable AFTER UPDATE OF usable ON sources
    WHEN OLD.usable IS NOT NEW.usable BEGIN
	UPDATE revisions SET graded = 0 WHERE serial IN
	    (SELECT serial FROM revisions WHERE origin = NEW.name);
END;

-- The views name r.*, so they are made again to be sure they carry it.
DROP VIEW preferred;
DROP VIEW shown;
CREATE VIEW shown AS SELECT r.*, s.derived AS derived FROM
    revisions r JOIN sources s ON s.name = r.origin WHERE s.usable = 1;
CREATE VIEW preferred AS SELECT * FROM (SELECT s.*, row_number() OVER
    (PARTITION BY s.serial ORDER BY s.checks DESC,
    s.origin = 'rootchanges' DESC, s.fetched_at, s.sha256) AS rank
    FROM shown s WHERE s.quarantined = 0) WHERE rank = 1;
