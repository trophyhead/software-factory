# Design — SF-102

## Summary
Fix SF-102: computeExpirationDate adds a fixed 365 days, so any term that crosses Feb 29 expires one day early (for example, effective 2027-03-01 gives 2028-02-29). Replace it with calendar-year arithmetic (same month and day, year + 1). A Feb 29 effective date always clamps to Feb 28 of the next year. Add unit tests and a Playwright regression test. Revision 2: AC7 now defines exactly when a term is 366 days, in agreement with the AC4 clamp; the test-plan statements are corrected.

## Approach
In src/domain/term.ts, rewrite computeExpirationDate(effectiveDate: string): string, keeping the signature. Parse with the existing parseDate (UTC midnight). Read getUTCFullYear(), getUTCMonth() and getUTCDate(). If the source date is Feb 29, return year + 1, Feb 28. The year after a leap year is never a leap year, so this always applies to Feb 29. Otherwise build Date.UTC(year + 1, month, day). Format with the existing formatDate. Remove the inline 365 * 24 * 60 * 60 * 1000 literal. Do not change termDays, isValidDate, DAY_MS, or the module's exports. Only UTC methods, so the result does not depend on the host time zone. No new dependencies. The domain stays pure, per AGENTS.md.

## Acceptance criteria
- **AC1** (unit) computeExpirationDate('2027-03-01') returns '2028-03-01' (the reported case).
- **AC2** (unit) Effective dates inside the leap-crossing window keep the same month and day: '2027-12-15' → '2028-12-15', and '2028-02-28' → '2029-02-28'.
- **AC3** (unit) Dates at the edges of the window are correct: '2027-02-28' → '2028-02-28', and '2028-03-01' → '2029-03-01'.
- **AC4** (unit) A leap-day effective date clamps to Feb 28: '2028-02-29' → '2029-02-28', and '2032-02-29' → '2033-02-28'.
- **AC5** (unit) Existing behavior still holds: '2026-01-15' → '2027-01-15', '2026-06-30' → '2027-06-30', and '2026-12-31' → '2027-12-31'.
- **AC6** (unit) For every effective date from 2026-01-01 to 2033-12-31 except Feb 29, the result has the same MM-DD and the year + 1, and isValidDate(result) is true.
- **AC7** (unit) For every effective date E from 2026-01-01 to 2033-12-31, with X = computeExpirationDate(E): termDays(E, X) is 366 if some Feb 29 falls strictly after E and on or before X, and 365 otherwise. The effective date itself never counts. Explicit cases: ('2027-03-01', '2028-03-01') → 366; ('2028-02-28', '2029-02-28') → 366; ('2028-02-29', '2029-02-28') → 365; ('2027-02-28', '2028-02-28') → 365; ('2028-03-01', '2029-03-01') → 365.
- **AC8** (unit) The existing termDays and isValidDate tests in tests/unit/term.test.ts pass unchanged.
- **AC9** (e2e) In the UI, submitting the New submission form with insured ID 4, line Marine cargo, effective date 2027-03-01, limit 1000000 and deductible 10000 shows a new-result message that contains 'Expiration date: 2028-03-01'.

## Files to change
- `src/domain/term.ts` — Rewrite computeExpirationDate to add one calendar year using UTC getters and Date.UTC. A Feb 29 effective date always maps to Feb 28 of the next year. Update the doc comment to state the clamp rule. No signature change. termDays and isValidDate stay as they are.
- `tests/unit/term.test.ts` — Add computeExpirationDate cases for AC1–AC5. Add loop-based checks for AC6 and AC7 over 2026-01-01 to 2033-12-31. For AC7, compute the expected 365/366 independently: check whether any Feb 29 lies in the range (E, X], strictly after E and on or before X. Also add the five explicit AC7 cases. Keep the existing tests.
- `e2e/expiration.spec.ts` — New Playwright spec: go to '/', fill new-insured-id=4, select new-line='marine_cargo', fill new-effective='2027-03-01', new-limit=1000000 and new-deductible=10000, click new-submit, and expect new-result toContainText('Expiration date: 2028-03-01').

## Scope
- Write paths: `src/domain/term.ts`, `tests/unit/term.test.ts`, `e2e/expiration.spec.ts`
- Protected paths requested: none
- New dependencies: none
- Schema changes: no
- UI impact: yes (browser tests run)

## Test plan
Run npm run typecheck, then npm test. The new unit cases AC1–AC7 must pass and the existing AC8 tests must still pass. Then run npm run e2e against a migrated and seeded database (DATABASE_URL set, PORT 3100): expiration.spec.ts (AC9) and the existing quote.spec.ts must both pass. To confirm the tests reproduce the bug, run them against the current 365-day implementation: AC1, both AC2 cases (2028-02-28 currently gives 2029-02-27), AC6, AC7 and AC9 should fail. AC3, AC4, AC5 and AC8 already pass on today's code; they guard against regressions rather than reproduce the bug.

## Risks
- Existing submissions with an effective date from 2027-03-01 to 2028-02-28 may already have an expiration one day early. This change does not correct stored data (see outOfScope).
- The e2e test inserts a new submission row each run. Insured 4 and row 1 are unchanged, so quote.spec.ts is unaffected, but rows build up until the database is reseeded.
- Under the clamp rule, a Feb 29 effective date gives a 365-day term ending Feb 28 (AC4, AC7). Underwriting confirmed this convention in design. Any downstream pro-rating by days should expect it.
- If the implementation used local-time Date methods instead of UTC, results could shift by a day depending on the host time zone. AC6 and AC7 catch this under the test runner's time zone only, so the implementation must use UTC methods.
- If the AC7 test computes its expected value with the same calendar logic as the implementation, it proves nothing. The expected value must come from the independent Feb 29 check described in filesToChange.

## Out of scope
- Fixing existing submissions with wrong expiration dates. Follow-up for the DBA: identify them with SELECT id FROM submissions WHERE expiration_date <> (effective_date + interval '1 year')::date (Postgres also turns Feb 29 into Feb 28 here, matching the clamp rule), then correct them with a reviewed script or migration that has a rollback plan. db/migrations/** is protected.
- Changes to db/seed/canonical-seed.sql (it already has the correct 2027-03-01 → 2028-03-01).
- Any change to rating (src/domain/rating.ts) or premium calculation.
- Terms other than 12 months, or a configurable term length.
- UI changes in public/**.

## Refactoring suggestions (not in this change)
- If terms other than 12 months are ever needed, generalize to addCalendarMonths(date, months) with end-of-month clamping, and have computeExpirationDate call it with 12.
- Consider having the API validate that a stored expiration matches computeExpirationDate (or derive it on read) so bad stored data shows up, after the DBA backfill is done.
