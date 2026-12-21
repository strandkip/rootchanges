-- Events (decision 0012, step 2): a log of what happened, in time
-- order, each told in a sentence. Each comes from a source: for now
-- only 'root zone', from a classifier (src/events.ts) run on each
-- revision against the one before; later perhaps name server lookups
-- or TLDs' CDS records, which are observations at a time, not
-- revisions. So an event is keyed by when it happened, and names the
-- serial that is its evidence only where there is one.
--
-- at is when it happened, as best known: for a revision, when it was
-- fetched, or for one back-filled from an archive, its date there.
-- found is when rootchanges learnt of it, which may be years later:
-- for a revision, when its first copy was filed here, or NULL where
-- that is not known (copies from archives filed before migration
-- 0010). Events from the root zone are worked out, like the rest, and
-- replaced, by source and serial, whenever their revision is worked
-- out again; both times come from the revision, so they stay the same.
CREATE TABLE events (
	id INTEGER PRIMARY KEY,
	at INTEGER NOT NULL,		-- ms since the epoch
	found INTEGER,			-- likewise; NULL if not known
	source TEXT NOT NULL,		-- 'root zone', for now
	serial INTEGER,			-- the revision, where there is one
	ord INTEGER NOT NULL,		-- its place among those at one time
	tld TEXT NOT NULL,		-- "." for the root zone's own records
	kind TEXT NOT NULL,		-- as Kind in src/events.ts
	text TEXT NOT NULL,		-- a sentence
	short TEXT NOT NULL		-- a phrase, for a headline
);
CREATE INDEX events_at ON events (at, ord);
CREATE INDEX events_serial ON events (source, serial);
CREATE INDEX events_tld ON events (tld, at);

-- How many events a revision has, NULL until it is classified, and its
-- headline, built from them. Every revision worked out before this is
-- NULL, so the scheduled runs work them all out again, newest first.
ALTER TABLE changes ADD COLUMN events INTEGER;
ALTER TABLE changes ADD COLUMN headline TEXT;
