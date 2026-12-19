-- What each source's terms allow, and whether its files may be
-- downloaded (Joe, 19 December 2026). A source's revisions may be
-- shown, once it is usable, without its files being offered: by
-- default they are not. Our own fetches may be. To allow a source's:
--   npx wrangler d1 execute rootchanges --remote \
--     --command "UPDATE sources SET downloads = 1 WHERE name = 'NAME'"

-- The terms the source's files come with, as far as they are known;
-- shown with the source.
ALTER TABLE sources ADD COLUMN terms TEXT NOT NULL DEFAULT
    'Not known.';
-- 1 if its files may be downloaded from here.
ALTER TABLE sources ADD COLUMN downloads INTEGER NOT NULL DEFAULT 0;

UPDATE sources SET downloads = 1, terms = 'The root zone as IANA ' ||
    'and the root servers publish it. rootchanges offers its copies ' ||
    'for anyone to download.' WHERE name = 'rootchanges';
UPDATE sources SET terms = 'Not known. The repository''s licence ' ||
    'covers its scripts, not the zones.'
    WHERE name IN ('saveroot', 'saveroot-journal');

-- shown carries downloads, so that each copy knows whether its file
-- may be offered. preferred is built on shown, so it goes too.
DROP VIEW preferred;
DROP VIEW shown;
CREATE VIEW shown AS SELECT r.*, s.downloads AS downloads FROM
    revisions r JOIN sources s ON s.name = r.origin WHERE s.usable = 1;
CREATE VIEW preferred AS SELECT * FROM (SELECT s.*, row_number() OVER
    (PARTITION BY s.serial ORDER BY s.checks DESC,
    s.origin = 'rootchanges' DESC, s.fetched_at, s.sha256) AS rank
    FROM shown s WHERE s.quarantined = 0) WHERE rank = 1;

-- IANA's corpus of the root zones it has published, from 1999, kept in
-- the kjd/root-zone-history repository on GitHub (Joe, 19 December
-- 2026). It is credited by its dataset and repository until its owner
-- says how they would like it named (decision 0005). Joe allowed it,
-- shown and downloadable, the same day: its README puts the root zone
-- in the public domain.
INSERT INTO sources (name, title, url, credit, usable, note, terms,
    downloads) VALUES
	('root-zone-history', 'root-zone-history',
	    'https://github.com/kjd/root-zone-history',
	    'IANA''s corpus of the root zones it has published, from 1999, sparse before 2005, from the kjd/root-zone-history repository on GitHub.',
	    1, 'Usable, and its files downloadable (Joe, 19 December 2026).',
	    'Public domain, as the repository''s README says of the root zone.',
	    1);
