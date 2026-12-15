
**Design agent** _(turn 1, questions)_:

## Root cause

`src/domain/term.ts:14` adds a fixed number of milliseconds instead of a calendar year:

```ts
return formatDate(new Date(effective.getTime() + 365 * 24 * 60 * 60 * 1000));
```

Any term that crosses a Feb 29 is 366 days long, so adding 365 days lands one day early. That is why it "only happens on some dates":

- **Affected:** any effective date from **2027-03-01 through 2028-02-28** (and the same window before every leap year, e.g. 2031-03-01 to 2032-02-28). Example: 2027-03-01 → 2028-02-29 (wrong, should be 2028-03-01). 2027-12-15 → 2028-12-14 (wrong, should be 2028-12-15).
- **Not affected:** everything in the current test file (`tests/unit/term.test.ts:5-12`) uses 2026 dates, which is why the tests pass.

Other findings:
- The only caller is `POST /api/submissions` (`src/app.ts:76`). Rating (`src/domain/rating.ts`) does not use term dates, so **no protected path is needed**.
- The seed data (`db/seed/canonical-seed.sql:40`) already has the correct value, `2027-03-01 → 2028-03-01`, so seed and code currently disagree.
- `termDays` and `isValidDate` are correct and stay as they are.

## Proposed fix

Change `computeExpirationDate` to do calendar arithmetic: same month and day, year + 1, using UTC getters and setters. Keep it pure, with no new dependency. The one real decision is what to do with a **Feb 29 effective date**, because the next year has no Feb 29.

## Questions

**Glenn Anderson:** 1) Clamp: a 2028-02-29 effective date expires 2029-02-28. 2) Yes, keep the data backfill out of this ticket; note it in the design as a follow-up for the DBA. 3) Yes, add the Playwright regression test. 4) Always 12 months for now; keep the signature.

**Design agent** _(turn 2, proposal)_:

## Proposed design: SF-102

With your answers there are no open decisions left. Here is the full design.

**Fix:** `computeExpirationDate` in `src/domain/term.ts:12-15` will add one calendar year instead of adding 365 days. It keeps the same month and day and adds 1 to the year, using UTC getters and `Date.UTC`. A Feb 29 effective date clamps to Feb 28 of the next year. The function signature, `termDays`, and `isValidDate` stay as they are. The literal on line 14 goes away, so `DAY_MS` is used only by `termDays`.

**Tests:**
- **Unit** (`tests/unit/term.test.ts`): the reported date, the edges of the affected window, the leap-day clamp, and the existing 2026 cases. Two exhaustive loops over 2026-01-01 to 2033-12-31 check that the month and day are kept and that every term is 365 or 366 days. These loops guard against this whole class of bug coming back.
- **E2E** (new file `e2e/expiration.spec.ts`): fill in the New submission form with effective date 2027-03-01 and check that `new-result` shows `Expiration date: 2028-03-01`. This uses the existing `data-testid`s in `public/index.html:41-62`, so no UI code changes.

**Guardrails:** no protected paths, no new dependencies, no schema change.

**Follow-up for the DBA (not in this ticket):** existing rows with an effective date from 2027-03-01 to 2028-02-28 may have an expiration one day early. A read-only query can find them: `SELECT id FROM submissions WHERE expiration_date <> (effective_date + interval '1 year')::date`. Postgres's `+ interval '1 year'` also turns Feb 29 into Feb 28, so the query matches the clamp rule. Fixing the rows needs a reviewed script with a rollback plan.

Reply "agreed" to hand this to the coding agent, or tell me what to change.

**Glenn Anderson:** The build escalated. The coding agent could not satisfy locked test AC7 and reported that it contradicts AC4: a 2028-02-29 effective date clamps to 2029-02-28, a 365-day term, but AC7 counts the effective date itself as a contained Feb 29 and expects 366. Keep the clamp rule from AC4 and fix AC7 so the two agree. Re-check the other criteria for the same kind of conflict.

**Design agent** _(turn 3, proposal)_:

## Revised design: SF-102 (AC7 fixed)

**What was wrong:** AC7 said a term is 366 days when it "contains a Feb 29" but never said whether the effective date itself counts. `termDays` subtracts the effective date from the expiration date, so the extra leap day only shows up if it falls **after** the effective date and **on or before** the expiration date. A 2028-02-29 effective date is not after itself, so under the AC4 clamp its term is 365 days. That is what the coding agent reported.

**New AC7:** the term is 366 days exactly when some Feb 29 falls strictly after the effective date and on or before the expiration date; otherwise it is 365. It now lists the edge cases explicitly:

| Effective | Expiration | termDays |
|---|---|---|
| 2027-03-01 | 2028-03-01 | 366 |
| 2028-02-28 | 2029-02-28 | 366 |
| **2028-02-29** | **2029-02-28** | **365** (agrees with AC4) |
| 2027-02-28 | 2028-02-28 | 365 |
| 2028-03-01 | 2029-03-01 | 365 |

**Re-check of the other criteria:**
- **AC1–AC5, AC8, AC9:** no conflicts. AC4 and AC7 now agree. AC9 uses insured 4 (in the seed) and the existing `data-testid`s.
- **AC6:** already leaves out Feb 29 effective dates, so it does not clash with AC4. No change.
- **Test plan (same kind of error, fixed):** it said only "AC2 (first case)" fails on today's code. Both AC2 cases fail: 2028-02-28 + 365 days gives 2029-02-27. AC3, AC4 and AC5 already pass on today's code, so they guard against regressions rather than reproduce the bug. The test plan now says this.
- **Approach (wording only):** the year after a Feb 29 is never a leap year, so the clamp always applies to a Feb 29 effective date. The approach now says so instead of describing it as a check.

Scope, files, guardrails and the DBA follow-up are unchanged. Reply "agreed" to hand this back to the coding agent.
