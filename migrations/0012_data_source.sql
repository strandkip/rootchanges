-- Where each copy's bytes came from, as against the collection that
-- holds it (origin): a root server's or transfer server's name, the
-- host a zone file was fetched from, "IANA", or "unknown" (decision
-- 0008, Joe, 20 December 2026).
ALTER TABLE revisions ADD COLUMN data_source TEXT NOT NULL
    DEFAULT 'unknown';

-- Our own fetches say where they came from in source: "AXFR from NAME
-- (ADDRESS)", or the zone file's URL.
UPDATE revisions SET data_source = substr(source, 11,
    instr(source, ' (') - 11)
    WHERE origin = 'rootchanges' AND source LIKE 'AXFR from % (%)';
UPDATE revisions SET data_source = 'www.internic.net'
    WHERE origin = 'rootchanges' AND
    source = 'https://www.internic.net/domain/root.zone';

-- IANA's corpus holds IANA's own copies from the day its Root Zone
-- Management system went live, 21 July 2011 (RZM_FIRST in inbox.ts).
UPDATE revisions SET data_source = 'IANA'
    WHERE origin = 'root-zone-history' AND serial >= 2011072100;

-- The views name r.*, so they are made again to be sure they carry it.
DROP VIEW preferred;
DROP VIEW shown;
CREATE VIEW shown AS SELECT r.*, s.downloads AS downloads FROM
    revisions r JOIN sources s ON s.name = r.origin WHERE s.usable = 1;
CREATE VIEW preferred AS SELECT * FROM (SELECT s.*, row_number() OVER
    (PARTITION BY s.serial ORDER BY s.checks DESC,
    s.origin = 'rootchanges' DESC, s.fetched_at, s.sha256) AS rank
    FROM shown s WHERE s.quarantined = 0) WHERE rank = 1;
