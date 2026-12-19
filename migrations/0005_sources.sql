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
	usable INTEGER NOT NULL,	-- 1 if it may be shown and served
	note TEXT NOT NULL		-- why it is or is not usable
);

INSERT INTO sources (name, title, url, usable, note) VALUES
	('rootchanges', 'Fetched by rootchanges itself',
	    'https://rootchanges.strandkip.nl/', 1,
	    'IANA''s file and zone transfers, fetched by this Worker: always usable.'),
	('saveroot', 'saveroot, by Tony Finch',
	    'https://github.com/fanf2/saveroot', 0,
	    'Zone transfers from 2014 to 2021. Not usable until Tony Finch agrees (Joe, 19 December 2026).'),
	('saveroot-journal', 'saveroot''s BIND journal, from David Malone',
	    'https://github.com/fanf2/saveroot/tree/master/journal', 0,
	    'Changes from 2005 to 2014. Not usable until Tony Finch agrees (Joe, 19 December 2026).');

-- Which source each revision came from; everything so far is ours.
ALTER TABLE revisions ADD COLUMN origin TEXT NOT NULL DEFAULT 'rootchanges';

-- The revisions that may be shown: those from usable sources.
CREATE VIEW shown AS SELECT r.* FROM revisions r JOIN sources s ON
    s.name = r.origin WHERE s.usable = 1;
