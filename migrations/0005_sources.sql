-- Where revisions come from, and whether each source may be shown
-- (Joe, 19 December 2026). A revision from a source not yet usable is
-- held and checked like any other, but nothing public sees it: no
-- page, download, feed or number. To allow a source:
--   npx wrangler d1 execute rootchanges --remote \
--     --command "UPDATE sources SET usable = 1 WHERE name = 'NAME'"

CREATE TABLE sources (
	name TEXT PRIMARY KEY,
	title TEXT NOT NULL,		-- for people
	url TEXT NOT NULL,		-- where it is, or comes from
	credit TEXT NOT NULL,		-- what it is and whose, shown with it
	usable INTEGER NOT NULL,	-- 1 if it may be shown and served
	note TEXT NOT NULL		-- why it is or is not usable; not shown
);

INSERT INTO sources (name, title, url, credit, usable, note) VALUES
	('rootchanges', 'rootchanges',
	    'https://rootchanges.strandkip.nl/',
	    'Fetched by rootchanges itself, from the file IANA publishes or by zone transfer from the root servers and ICANN''s transfer servers, every fifteen minutes.',
	    1, 'Our own fetches: always usable.'),
	('saveroot', 'saveroot', 'https://github.com/fanf2/saveroot',
	    'Zone transfers made by Tony Finch (https://dotat.at/) from 2014 to 2021 and kept in his saveroot repository.',
	    0, 'Not usable until Tony Finch agrees (Joe, 19 December 2026).'),
	('saveroot-journal', 'saveroot''s journal',
	    'https://github.com/fanf2/saveroot/tree/master/journal',
	    'A BIND journal of the changes from 2005 to 2014, kept by David Malone (https://www.maths.tcd.ie/~dwmalone/) and published by Tony Finch in saveroot.',
	    0, 'Not usable until Tony Finch, who published it, agrees, and David Malone, who kept it, through him (Joe, 19 December 2026).');

-- Which source each revision came from; everything so far is ours.
-- No foreign key: SQLite will not add a column with REFERENCES and a
-- default that is not NULL. An origin that names no source here is
-- held and never shown, like one not yet usable, so an import must
-- use a name from this table.
ALTER TABLE revisions ADD COLUMN origin TEXT NOT NULL DEFAULT 'rootchanges';

-- The revisions that may be shown: those from usable sources.
CREATE VIEW shown AS SELECT r.* FROM revisions r JOIN sources s ON
    s.name = r.origin WHERE s.usable = 1;
