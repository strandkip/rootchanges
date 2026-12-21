-- Seven more checks (decision 0013), and the root zone's keys checked
-- as KSKs and ZSKs apart, since different people manage them (Joe, 21
-- December 2026). The old combined check's results go; revisions
-- already checked are worked out again, newest first, by the scheduled
-- runs. changes.compliance counts the checks run: 0 marks a revision
-- that could not be read, which has nothing to work out again.
DELETE FROM compliance WHERE "check" = 'root-keys';
UPDATE changes SET compliance = NULL WHERE compliance IS NOT NULL AND
    compliance > 0;
