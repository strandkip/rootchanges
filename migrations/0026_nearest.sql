-- A revision is compared only with one at most a week before it (Joe,
-- 21 December 2026; MAX_GAP_DAYS in src/derive.ts). One whose previous
-- revision held is further back is worked out as a baseline, and
-- nearest names that revision; NULL otherwise.
ALTER TABLE changes ADD COLUMN nearest INTEGER;

-- Revisions already compared across more than a week, by the dates in
-- their serials, are worked out again by the scheduled runs, newest
-- first. Their full diffs in R2 are left, unserved, and replaced if a
-- later comparison makes one. The changes rows go last, since the
-- others are found by them.
DELETE FROM events WHERE source = 'root zone' AND serial IN (SELECT
    serial FROM changes WHERE previous IS NOT NULL AND
    julianday(printf('%04d-%02d-%02d', serial / 1000000,
    serial / 10000 % 100, serial / 100 % 100)) -
    julianday(printf('%04d-%02d-%02d', previous / 1000000,
    previous / 10000 % 100, previous / 100 % 100)) > 7);
DELETE FROM tld_changes WHERE serial IN (SELECT serial FROM changes
    WHERE previous IS NOT NULL AND
    julianday(printf('%04d-%02d-%02d', serial / 1000000,
    serial / 10000 % 100, serial / 100 % 100)) -
    julianday(printf('%04d-%02d-%02d', previous / 1000000,
    previous / 10000 % 100, previous / 100 % 100)) > 7);
DELETE FROM changes WHERE previous IS NOT NULL AND
    julianday(printf('%04d-%02d-%02d', serial / 1000000,
    serial / 10000 % 100, serial / 100 % 100)) -
    julianday(printf('%04d-%02d-%02d', previous / 1000000,
    previous / 10000 % 100, previous / 100 % 100)) > 7;
