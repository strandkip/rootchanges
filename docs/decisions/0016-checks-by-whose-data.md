# 0016. Checks are grouped by whose data they look at

- **Status:** Accepted (Joe, 23 December 2026)
- **Recorded:** 23 December 2026
- **Adds to:** decision 0013

## Context

The compliance checks of decision 0013 look at things that different
parties are responsible for. Listed together, one TLD's glue that
disagrees with the DNS, as .sd's did in December 2026, sat in the same
strip as the root zone's signatures. Someone could read that strip and
think the IANA functions operator or the Root Zone Maintainer was
failing (Joe).

## Decision

Each check names the party whose data it looks at (`party` in
`src/compliance.ts`). The compliance page, its strip and its text twin
group the checks under those parties, each with a sentence saying
what that party does. A revision's table of results says whose data
each check looks at, and so do the front page's sentence and the
events a check makes.

| Party | Checks |
| --- | --- |
| The IANA functions operator (PTI) | KSK signatures, KSK algorithms, IANA's database, reserved names |
| The Root Zone Maintainer (Verisign) | serial, delegation-only, glue in use, ZONEMD, ZSK signatures, NSEC chain, ZSK algorithms |
| The root server operators | root server addresses |
| TLD managers | DS algorithms, DS digests, glue and the DNS |

The parties are listed in that order: the chain from IANA's database,
through the zone that is built from it, to the data that TLD managers
ask it to publish.

Where each check belongs is provisional: every check will be reviewed
later, in an exercise of its own, and "glue in use" in particular
might sit better beside the check against IANA's database (Joe).

## Consequences

- A check added later names its party, and the tests refuse one that
  names none.
- Events already worked out keep their old wording until their
  revisions are worked out again.
- `/compliance` and `/compliance.txt` change shape: each party is a
  second-level heading, and each check a third-level one under it,
  where checks were second-level headings before.
- Decision 0013's four groups, by what a check compares against, are
  kept as they were. They answer a different question.
