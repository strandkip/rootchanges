-- The BIND journal in fanf2/saveroot's journal/, rebuilt into a zone
-- for each serial it reaches, 2005 to 2014, from full copies in IANA's
-- corpus (Joe, 23 December 2026, decision 0017). Usable, so that its
-- copies count towards agreement; nothing derived from it is offered
-- for download until its terms are known, as for saveroot.
UPDATE sources SET usable = 1, derived = 0,
    note = 'Usable; its zones are rebuilt from a journal of changes, ' ||
    'and never preferred over a copy received whole. Nothing derived ' ||
    'from it offered for download until its terms are known (Joe, 23 ' ||
    'December 2026).',
    credit = 'Zones rebuilt from a BIND journal of the changes from ' ||
    '2005 to 2014, in the journal directory of the fanf2/saveroot ' ||
    'repository on GitHub, starting from full copies in IANA''s corpus.'
    WHERE name = 'saveroot-journal';

-- 1 for a source whose copies are rebuilt rather than received whole.
-- Such a copy is worked from only when no copy received whole, checked
-- as well, is held: the two can disagree, as a journal kept by one
-- server and a copy kept by another may, and which is worked from must
-- not change from one serial to the next.
ALTER TABLE sources ADD COLUMN rebuilt INTEGER NOT NULL DEFAULT 0;
UPDATE sources SET rebuilt = 1 WHERE name = 'saveroot-journal';

DROP VIEW preferred;
DROP VIEW shown;
CREATE VIEW shown AS SELECT r.*, s.derived AS derived, s.rebuilt AS rebuilt
    FROM revisions r JOIN sources s ON s.name = r.origin WHERE s.usable = 1;
CREATE VIEW preferred AS SELECT * FROM (SELECT s.*, row_number() OVER
    (PARTITION BY s.serial ORDER BY s.checks DESC, s.rebuilt,
    s.origin = 'rootchanges' DESC, s.fetched_at, s.sha256) AS rank
    FROM shown s WHERE s.quarantined = 0) WHERE rank = 1;
