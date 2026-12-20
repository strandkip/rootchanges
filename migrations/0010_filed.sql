-- When each copy was filed here, in milliseconds since 1970: for a copy
-- from an archive, fetched_at is when the archive fetched it, which
-- says nothing about whether that source is being back-filled now.
-- NULL for copies filed before this column (Joe, 20 December 2026).
ALTER TABLE revisions ADD COLUMN filed_at INTEGER;

-- The views name r.*, so they are made again to be sure they carry it.
DROP VIEW preferred;
DROP VIEW shown;
CREATE VIEW shown AS SELECT r.*, s.downloads AS downloads FROM
    revisions r JOIN sources s ON s.name = r.origin WHERE s.usable = 1;
CREATE VIEW preferred AS SELECT * FROM (SELECT s.*, row_number() OVER
    (PARTITION BY s.serial ORDER BY s.checks DESC,
    s.origin = 'rootchanges' DESC, s.fetched_at, s.sha256) AS rank
    FROM shown s WHERE s.quarantined = 0) WHERE rank = 1;

CREATE INDEX revisions_filed ON revisions (filed_at);
