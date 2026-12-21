-- Compliance (decision 0013): each revision's verdict on each check,
-- derived like the rest and replaced when the revision is worked out
-- again. changes.compliance is how many checks were run, NULL until
-- they have been, so that the scheduled runs check every revision,
-- newest first.
CREATE TABLE compliance (
	serial INTEGER NOT NULL,
	"check" TEXT NOT NULL,		-- as CHECKS in src/compliance.ts
	verdict TEXT NOT NULL,		-- consistent, inconsistent, not checked
	detail TEXT NOT NULL,
	PRIMARY KEY (serial, "check")
);
CREATE INDEX compliance_check ON compliance ("check", verdict, serial);

ALTER TABLE changes ADD COLUMN compliance INTEGER;
