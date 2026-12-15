# SF-101: Offer TRIA terrorism coverage as an optional quote endorsement

## What and why
Adds TRIA terrorism coverage as an optional endorsement on quotes, per SF-101. Brokers have asked for TRIA to be shown on quotes, and underwriting wants it offered as a tickable option on the quote panel. The rate is 3% of the premium after minimum with a $250 floor, and it is not offered for excess casualty. Ticket: SF-101. Actuarial sign-off: ACT-2026-114.

## Behavior changes
- Quote request with no `terrorism` flag or `terrorism: false`: unchanged. Same lines, labels, amounts and total as before.
- Quote request with `terrorism: true` on an eligible line: adds a `TRIA terrorism endorsement` breakdown line after `Premium after minimum`, equal to max(3% of premium after minimum, $250.00). State premium tax is now charged once on subtotal + TRIA, not on subtotal alone.
- Quote request with `terrorism: true` on excess casualty (e.g. submission 8): before, not applicable; after, returns 400 `{ error: 'TRIA terrorism endorsement is not available for excess_casualty' }` and saves no quote.
- Quote request with `terrorism` set to a non-boolean (e.g. `"yes"`): before, ignored; after, returns 400 `{ errors: ['terrorism must be a boolean'] }`.
- Quote panel: new checkbox `Add TRIA terrorism coverage` above Get quote. Unchecked on every submission selection. Hidden for excess casualty submissions.
- `computePremium` result: new field `terrorismPremium` (0 when not elected).

## How it was built
The TRIA rate, minimum, eligibility check and premium helper live in `src/domain/rating.ts`, which is a protected file approved under ACT-2026-114. `computePremium` takes an optional `terrorism` flag. When it is falsy, the code path is the existing one. The quote route validates the flag type and rejects ineligible lines before any rating or insert happens. The UI sends the checkbox state as `terrorism` and hides the option for excess casualty. No schema, seed, dependency or repository changes.

## How to test it manually
1. Start the app against a migrated and seeded database and open the submissions list.
2. Select row 1 (marine cargo, FL, $5M limit, $50k deductible). Confirm the `Add TRIA terrorism coverage` checkbox is unchecked.
3. Click Get quote with the box unchecked. Confirm quote total is $19,332.50 and there is no TRIA row in the breakdown.
4. Tick the checkbox and click Get quote. Confirm a `TRIA terrorism endorsement` row shows $570.00, `State premium tax (FL)` shows $342.48, and total is $19,912.48.
5. Edge case: select row 8 (excess casualty). Confirm the checkbox is hidden.
6. Select row 1 again. Confirm the checkbox is visible and unchecked, even though it was ticked on the earlier quote.
7. Optional API check: POST `{"terrorism": true}` to `/api/submissions/8/quote` and confirm a 400 with the excess casualty message.

## Things to look at closely
- **Rate and tax basis need to match the filed memo.** Confirm the 3% rate, the $250 minimum, and tax on subtotal + TRIA. Tax on subtotal + TRIA can differ from tax on subtotal plus tax on TRIA alone by about 1 cent. This was a deliberate design choice.
- **Election is only recorded in the breakdown labels.** There is no column for TRIA. Any later reporting has to find it by label text. Structured storage is a suggested follow-up.
- **Rate and minimum are hardcoded constants.** Moving them into reference data needs a migration and seed change, so it is out of scope here.
- **Review finding (minor, high), open:** the AC2 unit test compares `Math.abs` of line amounts, so a sign error on the TRIA line or the deductible credit would not fail it. Suggested fix: compare signed amounts.
- **Review finding (minor, medium), open:** no e2e test confirms that a rejected excess casualty request saves no quote row. The current code checks eligibility before `insertQuote`, but nothing tests that ordering. The design deliberately avoids row-count assertions.
- **Quote handler has no error handling in the UI.** The hidden checkbox prevents the excess casualty 400 from being reached from the UI, but a failed request is still an unhandled rejection. This is out of scope.
- **E2E tests add quote rows** to the shared test database. They assert only on responses and page content.

Verification: typecheck passed; unit tests 17/17; e2e 5/5.

### Commits
```
b605ad8 fix(SF-101): fix verification failures
0ad5d62 feat(SF-101): Offer TRIA terrorism coverage as an optional endorsement on
417544d test(SF-101): failing tests for acceptance criteria [locked]
```

## Factory record

| | |
|---|---|
| Ticket | SF-101: Offer TRIA terrorism coverage as an optional endorsement on quotes |
| Developer | Glenn Anderson |
| Run | `sf-101-3438` · branch `factory/SF-101-3438-offer-tria-terrorism-coverage-as-an-opti` |
| Environment | docker · sf-run-sf-101-3438 · snapshot `sanitized-20261215T173401` (PII masked: insureds.contact_name, insureds.contact_email, insureds.contact_phone, insureds.tax_id) |
| Design approval | Glenn Anderson · 2026-12-15 20:10 UTC · cli · sha256 `5daa5faa5d1f` |
| Protected paths approved | `src/domain/rating.ts` |
| Design dialogue | 2 turn(s) |
| Tests written first | `e2e/quote.spec.ts`, `tests/unit/rating.test.ts` · red confirmed: yes |
| Code attempts | 2 |
| Verification | ✓ typecheck · ✓ unit (17/17) · ✓ e2e (5/5) |
| Independent review | approve · 2 minor · fix rounds: 0 |
| Guardrail events | 1 tool call(s) blocked by policy |

### Code loop

| Build | Attempt | Typecheck | Unit | Failures |
|---|---|---|---|---|
| 1 | 1 | ✓ | ✓ | - |
| 1 | 2 | ✓ | ✓ | - |

### Review findings

| Severity | Confidence | Finding | Location |
|---|---|---|---|
| minor | high | AC2 compares line amounts through Math.abs, so a sign error would not be caught | `tests/unit/rating.test.ts:108` |
| minor | medium | No test checks that a rejected TRIA request leaves no quote row | `e2e/quote.spec.ts:17` |

### Guardrail events

| Stage | Tool | Target | Rule |
|---|---|---|---|
| tests | Bash | `cd "~/.software-factory/worktrees/sf-101-3438/target-app"` | command-pattern |

### Cost ledger

| Stage | Model | Calls | Tokens in / out | Agent time | Cost (API list) |
|---|---|---|---|---|---|
| design | opus | 2 | 178K / 12K | 107s | $1.38 |
| tests | sonnet | 1 | 420K / 9K | 61s | $0.40 |
| code | sonnet | 2 | 651K / 5K | 42s | $1.01 |
| review | opus | 1 | 212K / 4K | 36s | $0.64 |
| pr | haiku | 1 | 11K / 2K | 11s | <$0.01 |
| **Total** | | 7 | | | **$3.43** |

<sub>Costs are API list-price equivalents reported by the harness. Human gates: protected-path=approved, design=approved.</sub>

<details><summary>Approved design (SF-101)</summary>

# Design — SF-101

## Summary
Add an optional TRIA terrorism endorsement to quotes. The premium is 3% of the premium after minimum, with a $250 floor. It appears as its own breakdown line, and state premium tax is charged on subtotal + TRIA as a single tax line. It is not available for excess casualty: the API returns 400 and the UI hides the option. When the endorsement is not elected, quotes are unchanged. The change to the protected file src/domain/rating.ts was approved by the developer under actuarial sign-off ACT-2026-114.

## Approach
1) src/domain/rating.ts (protected, approved): add optional `terrorism?: boolean` to RatingInput; export constants TRIA_RATE = 0.03 and TRIA_MIN_PREMIUM = 250, plus pure helpers isTerrorismEligible(line) (false only for excess_casualty) and terrorismPremium(subtotal) = Math.max(roundCents(subtotal * TRIA_RATE), TRIA_MIN_PREMIUM). In computePremium, when input.terrorism is true: throw an Error if the line is ineligible; tria = terrorismPremium(subtotal); statePremiumTax = roundCents((subtotal + tria) * statePremiumTaxRate(state)); total = roundCents(subtotal + tria + statePremiumTax); insert { label: 'TRIA terrorism endorsement', amount: tria } after 'Premium after minimum' and before the state tax line. Add `terrorismPremium: number` to PremiumResult (0 when not elected). When terrorism is falsy, the code path and outputs (lines, labels, amounts, total) are identical to today. Add a comment citing ACT-2026-114. 2) src/app.ts: in the quote route, read `const body = (req.body ?? {}) as Record<string, unknown>`; if body.terrorism !== undefined and typeof body.terrorism !== 'boolean', return 400 { errors: ['terrorism must be a boolean'] }; after loading the submission, if body.terrorism === true and !isTerrorismEligible(submission.line_of_business), return 400 { error: 'TRIA terrorism endorsement is not available for excess_casualty' } before calling computePremium or insertQuote; pass terrorism: body.terrorism === true into computePremium. Repositories are unchanged. 3) public/index.html: add a wrapper `<label id="tria-option" data-testid="tria-option">` containing `<input type="checkbox" id="tria-checkbox" data-testid="tria-checkbox">` with the label text 'Add TRIA terrorism coverage', placed in the detail panel before the Get quote button. 4) public/app.js: in showDetail, uncheck the checkbox and set the tria-option hidden property to (s.line_of_business === 'excess_casualty'); in the Get quote handler, send body JSON.stringify({ terrorism: $('tria-checkbox').checked }). Breakdown rendering already loops over the lines, so the new line appears without further changes. All money math goes through roundCents. No new dependencies, no schema or seed changes.

## Acceptance criteria
- **AC1** (unit) computePremium without `terrorism` (and with terrorism: false) returns exactly today's results. Cyber FL, $2,000,000 limit, $100,000 deductible, factor {0.0085, 2500}: total 15,567.75, 4 lines with labels ['Base premium','Deductible credit','Premium after minimum','State premium tax (FL)'], terrorismPremium 0. Cyber OH, $100,000 limit, $10,000 deductible: total 2,550.00, 4 lines.
- **AC2** (unit) Cyber TX, $2,000,000 limit, $25,000 deductible, factor {0.0085, 2500}, terrorism: true gives subtotal 17,000.00, terrorismPremium 510.00, statePremiumTax 280.16, total 17,790.16, and 5 lines in this order: 'Base premium' 17,000, 'Deductible credit' -0, 'Premium after minimum' 17,000, 'TRIA terrorism endorsement' 510, 'State premium tax (TX)' 280.16.
- **AC3** (unit) State tax is one line computed on subtotal + TRIA. Professional liability NY, $3,000,000 limit, $50,000 deductible, factor {0.006, 3000}, terrorism: true gives subtotal 17,100.00, TRIA 513.00, tax 634.07 (3.6% × 17,613 = 634.068 rounded half-up), total 18,247.07, and exactly one line whose label starts with 'State premium tax'.
- **AC4** (unit) The $250 TRIA minimum applies to the premium after minimum. Cyber OH, $100,000 limit, $10,000 deductible, factor {0.0085, 2500}, terrorism: true gives subtotal 2,500.00 (minimum premium), TRIA 250.00 (3% = 75 is raised to 250), tax 55.00, total 2,805.00.
- **AC5** (unit) terrorismPremium boundaries: subtotal 8,000 → 250.00; subtotal 8,333.33 → 250.00; subtotal 8,400 → 252.00; subtotal 17,000 → 510.00.
- **AC6** (unit) isTerrorismEligible returns false for 'excess_casualty' and true for 'cyber', 'professional_liability' and 'marine_cargo'. computePremium with lineOfBusiness 'excess_casualty' and terrorism: true throws an Error.
- **AC7** (e2e) API: POST /api/submissions/8/quote (excess casualty in the seed data) with body {"terrorism": true} returns 400 with error 'TRIA terrorism endorsement is not available for excess_casualty'. The same request with {"terrorism": false} or no body returns 201. POST /api/submissions/1/quote with {"terrorism": "yes"} returns 400 with errors ['terrorism must be a boolean']. These checks need the running server and database, so they run as Playwright request-fixture tests in e2e/.
- **AC8** (e2e) API: POST /api/submissions/1/quote (marine cargo, FL, $5M limit, $50k deductible) with {"terrorism": true} returns 201 with total_premium 19,912.48 and a breakdown containing { label: 'TRIA terrorism endorsement', amount: 570 } and 'State premium tax (FL)' 342.48. With no body it returns total_premium 19,332.50 and 4 breakdown lines.
- **AC9** (e2e) UI: selecting submission row 1 shows tria-checkbox unchecked. Ticking it and clicking Get quote shows a breakdown row 'TRIA terrorism endorsement' with $570.00 and quote-total '$19,912.48'. Without ticking it, quote-total is '$19,332.50' and there is no TRIA row.
- **AC10** (e2e) UI: selecting submission row 8 (excess casualty) hides tria-option. Then selecting row 1 shows it again, unchecked, even if it was ticked earlier on another submission.

## Files to change
- `src/domain/rating.ts` — PROTECTED, approved (ACT-2026-114). Add `terrorism?: boolean` to RatingInput, TRIA_RATE and TRIA_MIN_PREMIUM constants, isTerrorismEligible(), terrorismPremium(), and `terrorismPremium` on PremiumResult. In computePremium: add the TRIA line, charge tax on subtotal + TRIA, and throw for ineligible lines. The no-TRIA path stays unchanged.
- `src/app.ts` — Quote route: read the optional `terrorism` boolean from the body, validate its type (400), reject it for ineligible lines (400) before rating or saving, and pass it to computePremium.
- `public/index.html` — Add the 'Add TRIA terrorism coverage' checkbox (data-testid tria-checkbox) inside a wrapper (data-testid tria-option) in the detail panel, next to Get quote.
- `public/app.js` — showDetail: uncheck the checkbox and hide the wrapper for excess_casualty. Get quote: send { terrorism: checked } as the JSON body.
- `public/styles.css` — Optional: small spacing rule for the checkbox label, only if needed.
- `tests/unit/rating.test.ts` — Add tests for AC1–AC6. The existing tests stay unchanged and act as the no-TRIA regression check.
- `e2e/quote.spec.ts` — Add the API tests (AC7, AC8) using Playwright's request fixture and the UI tests (AC9, AC10). The existing test stays.

## Scope
- Write paths: `src/domain/rating.ts`, `src/app.ts`, `public/index.html`, `public/app.js`, `public/styles.css`, `tests/unit/rating.test.ts`, `e2e/quote.spec.ts`
- Protected paths requested: `src/domain/rating.ts` (Developer approved: actuarial signed off on the TRIA rating in the underwriting memo, ref ACT-2026-114.)
- New dependencies: none
- Schema changes: no
- UI impact: yes (browser tests run)

## Test plan
Unit tests (vitest, tests/unit/rating.test.ts): AC1 is a regression check on the current outputs with terrorism omitted or false; AC2–AC5 cover TRIA amounts, line order, combined tax, rounding and the minimum; AC6 covers eligibility and the throw. E2E tests (Playwright, e2e/quote.spec.ts, migrated and seeded DB on port 3100): AC7–AC8 are API tests using the request fixture against seed submissions 1 and 8; AC9–AC10 are UI tests for the checkbox, the TRIA breakdown row, the totals, hiding the option for excess casualty, and the reset when switching submissions. Run npm run typecheck, npm test, and npm run e2e before finishing.

## Risks
- This changes filed rating logic. The PR should cite ACT-2026-114, and the reviewer should confirm that the 3% rate, the $250 minimum, and charging tax on subtotal + TRIA match the filed memo.
- Whether TRIA was elected is recorded only by the line in the quote's breakdown jsonb; there is no separate column. Any later reporting would have to find it by label text.
- Because tax is charged on subtotal + TRIA in one step, a TRIA quote's tax is not always the old tax plus tax on TRIA alone; the two can differ by 1 cent. This was chosen deliberately.
- The e2e tests create quote rows in the shared test database. They only assert on the response or the page, not on row counts, so this is harmless but adds data.
- computePremium now throws for excess casualty with TRIA. The only caller is the quote route, which checks eligibility first, so users should never see a 500.
- The Get quote handler has no error handling today. If the 400 for excess casualty were somehow triggered from the UI, it would be an unhandled rejection. Hiding the checkbox prevents that.

## Out of scope
- A database column or migration to record the TRIA election (schema change).
- Moving the TRIA rate or minimum into rating_factors or the seed data (protected path db/seed/**).
- State-specific TRIA rates, TRIA on policy issuance or documents, or removing TRIA after a quote is issued.
- Showing TRIA in the submission list or detail fields.
- Error messages in the UI for failed quote requests.

## Refactoring suggestions (not in this change)
- Move TRIA_RATE and TRIA_MIN_PREMIUM into reference data (rating_factors or an endorsements table) so rate changes don't need code changes. This needs a migration and seed change with DBA and actuarial review.
- Add an `endorsements` jsonb or text[] column on quotes so elections are stored as structured data rather than inferred from breakdown labels.
- Add try/catch with a visible error message to the Get quote handler in public/app.js, as the new-submission form already does.

</details>

---
Opened by software-factory. **A human reviews and merges.** The factory never pushes to `main`.
