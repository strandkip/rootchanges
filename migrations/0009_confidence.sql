-- How far each revision can be trusted, from 1, the lowest, to 5 (Joe,
-- 19 December 2026): 5 when its ZONEMD and DNSSEC check, 4 when every
-- signature does but there is no ZONEMD, since delegations and glue
-- are not signed, and 1 otherwise, for now. Kept as a column, not
-- worked out from checks, so that other evidence, such as copies from
-- other sources that agree, can fill in the steps between later.
ALTER TABLE revisions ADD COLUMN confidence INTEGER NOT NULL DEFAULT 1;
UPDATE revisions SET confidence = CASE checks WHEN 2 THEN 5 WHEN 1
    THEN 4 ELSE 1 END;
