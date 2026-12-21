-- Events that name a key by its tag now describe it: its algorithm, an
-- RSA key's modulus, the symmetric key it is comparable to, and
-- whether it is traditional or post-quantum (src/strength.ts; Joe, 21
-- December 2026). Revisions with such events are classified again, so
-- that their sentences say so; the scheduled runs do it, newest first.
UPDATE changes SET events = NULL WHERE serial IN (SELECT serial FROM
    events WHERE source = 'root zone' AND kind IN ('key-added',
    'key-removed', 'key-revoked', 'ds', 'signed', 'ds-algorithm',
    'tld-added'));
