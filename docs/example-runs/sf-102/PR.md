# SF-102: Fix policy expiration one day early when a term crosses Feb 29

## What and why
Fixes SF-102. `computeExpirationDate` added a fixed 365 days, so any 12-month term that spans a Feb 29 expired one day early. For example, a March 1, 2027 effective date produced an expiration of Feb 29, 2028 instead of March 1, 2028. The function now adds one calendar year using UTC date arithmetic.

## Behavior changes
- Effective 2027-03-01: expiration was 2028-02-29, now 2028-03-01.
- Effective 2028-02-28: expiration was 2029-02-27, now 2029-02-28.
- Effective 2028-02-29 (leap day): expiration was 2029-02-27, now 2029-02-28. This is a clamp to Feb 28, so the term is 365 days.
- Effective dates that do not cross Feb 29 (for example 2026-06-30): unchanged, 2027-06-30.
- Function signature, `termDays`, `isValidDate`, and exports are unchanged.

## How it was built
`src/domain/term.ts` reads the UTC year, month, and day of the effective date and returns `Date.UTC(year + 1, month, day)`, formatted with the existing `formatDate`. A Feb 29 effective date maps to Feb 28 of the next year. Underwriting confirmed this clamp convention during design. The fixed 365-day literal is removed. UTC methods are used so the result does not depend on the host time zone. No new dependencies, and the domain module stays pure.

Tests: unit cases in `tests/unit/term.test.ts` cover the reported case, the window edges, the leap-day clamp, and existing behavior. Two loop-based checks run over 2026-01-01 to 2033-12-31. One checks that the expiration keeps the same month and day. The other checks that the term length is 366 days exactly when a Feb 29 falls in the term. That expected value is computed independently of the calendar logic. A Playwright spec (`e2e/expiration.spec.ts`) submits the reported case through the New submission form and checks the expiration shown in the result.

## How to test it manually
1. Migrate and seed the database, set `DATABASE_URL`, and start the app with `npm run dev`.
2. Open `/` and go to the New submission form.
3. Enter insured ID 4, line Marine cargo, effective date 2027-03-01, limit 1000000, deductible 10000.
4. Submit. The result should include `Expiration date: 2028-03-01`.
5. Edge case: repeat with effective date 2028-02-28. The result should show `Expiration date: 2029-02-28`.
6. Edge case: repeat with effective date 2028-02-29. The result should show `Expiration date: 2029-02-28`.
7. Optional: repeat with effective date 2026-06-30. The result should show `Expiration date: 2027-06-30`.

Note: each submission is stored, so repeated manual runs add rows until the database is reseeded.

## Things to look at closely
- **Open review nit (not blocking):** the list of Feb 29 dates in the AC7 loop test (`tests/unit/term.test.ts:71`) is hardcoded as `["2028-02-29", "2032-02-29"]`. It is correct for the current 2026–2033 range. If the range is widened, for example to 2036, the list must be updated or the test will fail even though the code is right.
- **Existing bad data is not fixed.** Submissions already stored with effective dates from 2027-03-01 to 2028-02-28 may still have a one-day-early expiration. This change does not touch stored data. The DBA follow-up is in the design notes and needs a separate reviewed migration, since `db/migrations/**` is protected.
- **Feb 29 terms are 365 days.** Under the clamp rule, a leap-day effective date gives a 365-day term. Any downstream pro-rating by day count should expect this.
- **Time zone:** the implementation must keep using UTC methods. Local-time methods could shift results by a day on some hosts.

### Commits
```
ab29ed1 fix(SF-102): Policy expiration date is one day early for some submissions
abf9d4a test(SF-102): failing tests for acceptance criteria [locked]
```

## Factory record

| | |
|---|---|
| Ticket | SF-102: Policy expiration date is one day early for some submissions |
| Developer | Glenn Anderson |
| Run | `sf-102-dbad` · branch `factory/SF-102-policy-expiration-date-is-one-day-early-` |
| Environment | docker · sf-run-sf-102-dbad · snapshot `sanitized-20261215T173401` (PII masked: insureds.contact_name, insureds.contact_email, insureds.contact_phone, insureds.tax_id) |
| Design approval | Glenn Anderson · 2026-12-15 17:40 UTC · cli · sha256 `02e16f0b02ce` |
| Design dialogue | 3 turn(s) |
| Tests written first | `tests/unit/term.test.ts`, `e2e/expiration.spec.ts` · red confirmed: yes |
| Code attempts | 1 (cap per policy) |
| Verification | ✓ typecheck · ✓ unit (19/19) · ✓ e2e (2/2) |
| Independent review | approve · 1 nit · fix rounds: 0 |
| Guardrail events | 4 tool call(s) blocked by policy |

### Code loop

| Attempt | Typecheck | Unit | Failures |
|---|---|---|---|
| 1 | ✓ | ✗ | tests/unit/term.test.ts › computeExpirationDate (SF-102) AC7: term is 365 or 366 days, 366 exactly when it contains a Feb 29 |
| 2 | ✓ | ✗ | tests/unit/term.test.ts › computeExpirationDate (SF-102) AC7: term is 365 or 366 days, 366 exactly when it contains a Feb 29 |
| 1 | ✓ | ✓ | - |

### Review findings

| Severity | Confidence | Finding | Location |
|---|---|---|---|
| nit | high | The AC7 list of Feb 29 dates is hardcoded and goes stale if the loop range is widened | `tests/unit/term.test.ts:71` |

### Guardrail events

| Stage | Tool | Target | Rule |
|---|---|---|---|
| review | Bash | `git log --stat --format='%h %s' 8e7dd31..HEAD; cat src/domain/term.ts;` | command-pattern |
| review | Bash | `npm run typecheck && npm test 2>&1 \| tail -20` | command-pattern |
| review | Bash | `npm test` | command-not-allowed |
| review | Bash | `npm run typecheck` | command-not-allowed |

### Cost ledger

| Stage | Model | Calls | Tokens in / out | Agent time | Cost (API list) |
|---|---|---|---|---|---|
| design | opus | 3 | 399K / 13K | 115s | $3.34 |
| tests | sonnet | 2 | 442K / 7K | 54s | $0.56 |
| code | sonnet | 3 | 974K / 8K | 68s | $1.22 |
| review | opus | 1 | 524K / 4K | 40s | $0.67 |
| pr | haiku | 1 | 9K / 2K | 11s | $0.00 |
| **Total** | | 10 | | | **$5.78** |

<sub>Costs are API list-price equivalents reported by the harness. Human gates: design=approved, design=approved.</sub>

<details><summary>Approved design (SF-102)</summary>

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

</details>

---
Opened by software-factory. **A human reviews and merges.** The factory never pushes to `main`.
