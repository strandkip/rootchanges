-- Zones in the inbox, and revisions, that a scheduled run has begun and
-- not finished: how many times each has been begun. One that uses more
-- memory or time than a run has would otherwise be begun again every
-- minute, and hold up the rest. A row goes when its item is done with.
CREATE TABLE tries (
	item TEXT PRIMARY KEY,
	n INTEGER NOT NULL
);
