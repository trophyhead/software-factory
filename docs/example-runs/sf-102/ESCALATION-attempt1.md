# Run sf-102-dbad needs a human

**Stage:** code

**Why it stopped:** No progress: the same failures repeated 2 times in a row

## Attempts
- Attempt 1: 1 failure(s)
  - tests/unit/term.test.ts › computeExpirationDate (SF-102) AC7: term is 365 or 366 days, 366 exactly when it contains a Feb 29
- Attempt 2: 1 failure(s)
  - tests/unit/term.test.ts › computeExpirationDate (SF-102) AC7: term is 365 or 366 days, 366 exactly when it contains a Feb 29

## Suggested next step
Open the worktree (~\.software-factory\worktrees\sf-102-dbad), read the last transcript (transcript.code.*.jsonl in the run folder), and either
fix it by hand, amend the design (factory resume sf-102-dbad --from design), or close the run.
