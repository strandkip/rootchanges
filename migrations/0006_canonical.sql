-- Copies of a serial compared by what they hold, not their bytes
-- (decision 0006).

-- The SHA-256, in hex, of the revision's records in canonical form,
-- kept in R2 at canonical/XX/DIGEST.zone.gz; NULL until worked out
-- after the revision is filed, "" if its records could not be read.
ALTER TABLE revisions ADD COLUMN content TEXT;

-- How well the revision was checked: 2 for ZONEMD and DNSSEC, 1 for
-- DNSSEC alone (every signature, for zones from before ZONEMD), 0 for
-- neither. Revisions filed so far were checked both ways or failed.
ALTER TABLE revisions ADD COLUMN checks INTEGER NOT NULL DEFAULT 0;
UPDATE revisions SET checks = 2 WHERE verified = 1;

-- One copy of each serial that may be shown, the one to work from:
-- the best checked, then our own fetch over an archive's, then the
-- first fetched, then by SHA-256, so that the choice never wavers.
-- Quarantined copies are never preferred.
CREATE VIEW preferred AS SELECT * FROM (SELECT s.*, row_number() OVER
    (PARTITION BY s.serial ORDER BY s.checks DESC,
    s.origin = 'rootchanges' DESC, s.fetched_at, s.sha256) AS rank
    FROM shown s WHERE s.quarantined = 0) WHERE rank = 1;
