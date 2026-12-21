-- The delegation-only check now uses RFC 9499's terms: an address below
-- a zone cut that no NS record names is mentioned as not glue, and
-- orphan glue is described as SAC048 does (Joe, 21 December 2026).
-- Verdicts are unchanged but details are not, so revisions already
-- checked are checked again; the scheduled runs do it, newest first.
-- changes.compliance counts the checks run: 0 marks a revision that
-- could not be read, which has nothing to check again.
UPDATE changes SET compliance = NULL WHERE compliance IS NOT NULL AND
    compliance > 0;
