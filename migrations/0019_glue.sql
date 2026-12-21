-- Glue is every address record at or below a zone cut, and an address
-- under no delegation is orphan glue (Joe, 21 December 2026). Revisions
-- already checked by the earlier delegation-only rule are checked
-- again; the scheduled runs do it, newest first. changes.compliance
-- counts the checks run, so it is never negative: 0 marks a revision
-- that could not be read, which no rule would check, and NULL one not
-- yet checked.
UPDATE changes SET compliance = NULL WHERE compliance IS NOT NULL AND
    compliance > 0;
