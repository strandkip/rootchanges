-- What a source's flag means changes (decision 0010): not that its
-- files may be downloaded as received, which only our own fetches are
-- now, but that its terms allow datasets derived from it, so that a
-- serial's records may be served on its word. The sources that had it
-- (ours, and the IANA corpus, which is in the public domain) allow both.
DROP VIEW preferred;
DROP VIEW shown;
ALTER TABLE sources RENAME COLUMN downloads TO derived;
CREATE VIEW shown AS SELECT r.*, s.derived AS derived FROM
    revisions r JOIN sources s ON s.name = r.origin WHERE s.usable = 1;
CREATE VIEW preferred AS SELECT * FROM (SELECT s.*, row_number() OVER
    (PARTITION BY s.serial ORDER BY s.checks DESC,
    s.origin = 'rootchanges' DESC, s.fetched_at, s.sha256) AS rank
    FROM shown s WHERE s.quarantined = 0) WHERE rank = 1;
