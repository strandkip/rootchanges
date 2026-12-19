-- What changed in revisions from archives is worked out again, now
-- that summaries say how each copy was checked and where it came
-- from, and that a revision from before the root was signed changes
-- nothing but its serial, not its signatures. Their numbers, in
-- stats, do not depend on either, and stay.
DELETE FROM tld_changes WHERE serial IN
    (SELECT serial FROM revisions WHERE origin != 'rootchanges');
DELETE FROM changes WHERE serial IN
    (SELECT serial FROM revisions WHERE origin != 'rootchanges');
