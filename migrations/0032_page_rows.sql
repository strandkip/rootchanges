-- When the rows that the big pages are drawn from were last made, and when
-- anything they come from last changed (src/pagerows.ts), in milliseconds
-- since 1970. They are kept in R2, and can be made again at any time. A
-- migration that changes what those pages show sets changed_at, as here.
CREATE TABLE page_rows (
	id INTEGER PRIMARY KEY CHECK (id = 1),
	changed_at INTEGER NOT NULL,
	made_at INTEGER NOT NULL,
	from_day INTEGER NOT NULL	-- the compliance window's first, YYYYMMDD
);
INSERT INTO page_rows (id, changed_at, made_at, from_day) VALUES (1, 0, 0, 0);

-- A source made usable, or not, changes what may be shown (decision 0005),
-- so the rows are due at once.
CREATE TRIGGER sources_page_rows AFTER UPDATE OF usable ON sources
    WHEN OLD.usable IS NOT NEW.usable BEGIN
	UPDATE page_rows SET made_at = 0;
END;
CREATE TRIGGER sources_page_rows_new AFTER INSERT ON sources BEGIN
	UPDATE page_rows SET made_at = 0;
END;
