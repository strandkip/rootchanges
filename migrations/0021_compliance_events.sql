-- A check that finds something inconsistent where the revision before
-- did not is an event, and so is one consistent again (Joe, 21
-- December 2026). Revisions already checked are worked out again, so
-- that their events say so; the scheduled runs do it, newest first.
-- changes.compliance counts the checks run: 0 marks a revision that
-- could not be read, which has nothing to work out again.
UPDATE changes SET compliance = NULL WHERE compliance IS NOT NULL AND
    compliance > 0;
