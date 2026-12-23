-- Work out again, once, every revision rootchanges fetched itself, so
-- that their summaries and headlines are written by today's code (Joe,
-- 23 December 2026): one whose records changed only in their serial
-- and signatures, but which had an event from its checks, said nothing
-- of the event. Marking events as not worked out makes each pending;
-- its row stays, and is replaced, so nothing goes missing meanwhile,
-- and its fetched time, which is its entry's updated, does not change.
UPDATE changes SET events = NULL
    WHERE serial IN (SELECT serial FROM shown WHERE origin = 'rootchanges');
