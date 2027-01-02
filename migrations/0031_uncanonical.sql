-- Revisions whose canonical form is still to be worked out. They are
-- looked for every minute, which read every revision held; now it reads
-- only these, of which there are usually none.
CREATE INDEX revisions_uncanonical ON revisions (serial, fetched_at)
    WHERE content IS NULL;
