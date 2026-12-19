-- The root's own keys, per revision (src/stats.ts): JSON, a list of the
-- apex's DNSKEYs and what each signs. NULL until worked out, which
-- makes the revision pending again (src/store.ts).

ALTER TABLE stats ADD COLUMN keys TEXT;
