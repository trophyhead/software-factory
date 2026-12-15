# Design — SF-101

## Summary
Add an optional TRIA terrorism endorsement to quotes. The premium is 3% of 'Premium after minimum' with a $250 minimum, shown as its own breakdown line, and state premium tax is recomputed on subtotal + TRIA as a single tax line. The option is exposed as an optional `triaTerrorism` boolean on POST /api/submissions/:id/quote and as a checkbox on the existing quote panel, hidden for excess casualty and rejected with 400 by the API for that line. When the endorsement is not selected, quotes are identical to today. Actuarial sign-off: ACT-2026-114.

## Approach
1) src/domain/rating.ts (protected; approved): add optional `triaTerrorism?: boolean` to RatingInput; export TRIA_RATE = 0.03, TRIA_MIN_PREMIUM = 250, `isTriaAvailable(line: LineOfBusiness): boolean` (false only for 'excess_casualty'), and `triaPremium(subtotal: number): number` = Math.max(roundCents(subtotal * TRIA_RATE), TRIA_MIN_PREMIUM). In computePremium, if triaTerrorism is true and the line is excess casualty, throw an Error. Otherwise compute tria = selected ? triaPremium(subtotal) : 0; statePremiumTax = roundCents((subtotal + tria) * statePremiumTaxRate(state)); total = roundCents(subtotal + tria + statePremiumTax). When selected, insert { label: 'TRIA terrorism endorsement', amount: tria } into lines between 'Premium after minimum' and the state tax line. Add `triaPremium: number` to PremiumResult (0 when not selected). The not-selected path must produce exactly today's numbers and the same 4 lines. Add a comment citing ACT-2026-114 next to the constants. 2) src/app.ts: in the quote route, read req.body?.triaTerrorism. If it is not undefined and not a boolean, return 400 { errors: ['triaTerrorism must be a boolean'] }. After loading the submission (404 handling unchanged), if triaTerrorism === true and !isTriaAvailable(line), return 400 { error: 'TRIA endorsement is not available for excess_casualty' } before calling computePremium or insertQuote. Pass triaTerrorism === true into computePremium. Persistence is unchanged: the breakdown JSON carries the TRIA line, total_premium includes it, and base_premium is still the base premium. 3) public/index.html: inside #detail-panel, above the Get quote button, add a wrapper (id 'tria-option', data-testid 'tria-option') containing <label class="checkbox"><input type="checkbox" id="tria-checkbox" data-testid="tria-checkbox"> Add TRIA terrorism coverage</label>. 4) public/app.js: in showDetail, set tria-option.hidden = (line === 'excess_casualty') and checkbox.checked = false. In the quote click handler, send body JSON.stringify({ triaTerrorism: true }) only when the checkbox is checked and the option is visible; otherwise send no flag. 5) public/styles.css: add a small `.checkbox` rule so the checkbox and its text sit inline (the global `label` rule is a grid).

## Acceptance criteria
- **AC1** (unit) Without the endorsement, computePremium output is unchanged. Cyber factor {baseRate 0.0085, minPremium 2500}, FL, limit 2,000,000, deductible 100,000, with triaTerrorism omitted and with triaTerrorism false: total 15,567.75, statePremiumTax 267.75, triaPremium 0, lines has exactly 4 entries with labels ['Base premium','Deductible credit','Premium after minimum','State premium tax (FL)']. Existing rating tests pass unmodified.
- **AC2** (unit) With the endorsement, 3% of 'Premium after minimum' is charged. Cyber factor, FL, limit 2,000,000, deductible 100,000, triaTerrorism true: subtotal 15,300.00 → triaPremium 459.00, statePremiumTax 275.78 (1.75% of 15,759.00), total 16,034.78.
- **AC3** (unit) The $250 minimum applies to the endorsement. Cyber factor, OH, limit 100,000, deductible 10,000, triaTerrorism true: subtotal 2,500.00 (line minimum) → triaPremium 250.00 (3% would be 75.00), statePremiumTax 55.00 (2% of 2,750.00), total 2,805.00.
- **AC4** (unit) The breakdown shows the endorsement as its own line. With triaTerrorism true, lines has 5 entries in order: 'Base premium', 'Deductible credit', 'Premium after minimum', 'TRIA terrorism endorsement' (amount = triaPremium), 'State premium tax (<STATE>)'. There is still exactly one state premium tax line.
- **AC5** (unit) triaPremium(subtotal) returns max(roundCents(subtotal × 0.03), 250): triaPremium(15,300) = 459, triaPremium(2,500) = 250, triaPremium(8,000) = 250, triaPremium(10,000) = 300. isTriaAvailable returns false for 'excess_casualty' and true for 'cyber', 'professional_liability' and 'marine_cargo'.
- **AC6** (unit) computePremium throws an Error when called with lineOfBusiness 'excess_casualty' and triaTerrorism true. With triaTerrorism false or omitted it returns the normal result for excess casualty.
- **AC7** (unit) API, with repositories mocked: POST /api/submissions/1/quote with no body, or with {"triaTerrorism": false}, returns 201 and calls insertQuote with a 4-line breakdown and the same total as computePremium without TRIA. With {"triaTerrorism": true} on a marine cargo FL submission (limit 5,000,000, deductible 50,000, factor 0.004/1500), it returns 201 and insertQuote receives total 19,912.48 and a breakdown containing {label 'TRIA terrorism endorsement', amount 570}.
- **AC8** (unit) API, with repositories mocked: {"triaTerrorism": true} on an excess_casualty submission returns 400 with body {"error": "TRIA endorsement is not available for excess_casualty"}, and insertQuote is not called. {"triaTerrorism": false} on excess_casualty returns 201.
- **AC9** (unit) API, with repositories mocked: {"triaTerrorism": "yes"} (or any non-boolean) returns 400 with body {"errors": ["triaTerrorism must be a boolean"]}, and insertQuote is not called. A nonexistent submission id with triaTerrorism true still returns 404.
- **AC10** (e2e) UI: open seed submission #1 (marine cargo, FL), tick tria-checkbox and click Get quote. The quote breakdown shows a 'TRIA terrorism endorsement' row of $570.00, and quote-total shows $19,912.48.
- **AC11** (e2e) UI: open seed submission #1 with the checkbox left unticked and click Get quote. No 'TRIA terrorism endorsement' row appears, and quote-total shows $19,332.50.
- **AC12** (e2e) UI: opening seed submission #8 (excess casualty) leaves the tria-option element hidden. Opening submission #1 afterwards shows tria-option with tria-checkbox unticked, even if it had been ticked before switching submissions.

## Files to change
- `src/domain/rating.ts` — PROTECTED, approved, actuarial ref ACT-2026-114. Add optional `triaTerrorism` to RatingInput; add TRIA_RATE, TRIA_MIN_PREMIUM, isTriaAvailable(), triaPremium(); add triaPremium to PremiumResult; in computePremium, add the TRIA line, compute tax on subtotal + TRIA, and throw for excess casualty with TRIA. The not-selected path is numerically and structurally unchanged.
- `src/app.ts` — Quote route: validate the optional boolean `triaTerrorism` (400 errors[] if not boolean); after the submission lookup, reject TRIA for excess casualty with 400 { error }; pass the flag to computePremium. No other routes change.
- `public/index.html` — Add the TRIA checkbox wrapper (data-testid tria-option / tria-checkbox) inside #detail-panel above the Get quote button.
- `public/app.js` — showDetail: hide the TRIA option for excess_casualty and reset the checkbox. Quote click: send { triaTerrorism: true } when the checkbox is ticked and visible.
- `public/styles.css` — Add a `.checkbox` label style so the checkbox and its text display inline.
- `tests/unit/rating.test.ts` — Add tests for AC1–AC6; keep the existing tests unchanged.
- `tests/unit/quote-api.test.ts` — New: vi.mock('../../src/db/repositories.js'), start createApp() on port 0, and exercise the quote route with fetch for AC7–AC9.
- `e2e/quote.spec.ts` — Add specs for AC10–AC12; keep the existing spec.

## Scope
- Write paths: `src/domain/rating.ts`, `src/app.ts`, `public/index.html`, `public/app.js`, `public/styles.css`, `tests/unit/rating.test.ts`, `tests/unit/quote-api.test.ts`, `e2e/quote.spec.ts`
- Protected paths requested: `src/domain/rating.ts` (Developer explicitly approved. The TRIA endorsement premium (3% of premium after minimum, $250 minimum, taxed with the policy) is a rating change; actuarial sign-off is recorded under ACT-2026-114 as part of the underwriting memo.)
- New dependencies: none
- Schema changes: no
- UI impact: yes (browser tests run)

## Test plan
Unit (vitest, no DB): extend tests/unit/rating.test.ts for AC1–AC6 using the existing cyberFactor fixture, asserting exact values with toBe. Add tests/unit/quote-api.test.ts, which mocks src/db/repositories.js (getSubmission, getRatingFactor and insertQuote, where insertQuote echoes its args), starts createApp() on an ephemeral port, and calls it with global fetch for AC7–AC9, including asserting that insertQuote is not called on 400s. E2E (Playwright, seeded DB): extend e2e/quote.spec.ts for AC10–AC12 using submission-row-1 and submission-row-8 and the tria-option / tria-checkbox / quote-total test ids. Run npm run typecheck, npm test, and npm run e2e.

## Risks
- This is a change to filed rating logic. The PR description should cite ACT-2026-114 so the regulatory and actuarial trail is traceable; reviewers should confirm the no-TRIA path is byte-for-byte unchanged (AC1 plus the unchanged existing tests).
- Recomputing tax on subtotal + TRIA, rather than adding separate tax amounts, can differ by $0.01 from a 'tax each piece' approach. The developer chose the combined method.
- The UI quote button has no error handling today. If the API returns 400 (which shouldn't happen from the UI because the option is hidden), the error is unhandled in the console, as with existing failures.
- Whether TRIA was selected is only recorded through the presence of the breakdown line, not as a column, so reporting on endorsement uptake has to query the JSON.
- The e2e specs depend on the canonical seed (submission #1 = marine cargo FL, #8 = excess casualty) and fixed rating factors.

## Out of scope
- Database schema changes, such as a TRIA flag column on quotes.
- Changes to seed or rating factor data.
- Offering TRIA for excess casualty, or any per-line TRIA rate variation.
- TRIA selection at submission creation, or editing or re-rating existing quotes.
- Changing state premium tax rates or other existing rating rules.
- General error display for failed quote requests in the UI.
- Broker-facing documents or quote PDFs.

## Refactoring suggestions (not in this change)
- If more optional endorsements are coming, move to a data-driven endorsement list (code, label, rate, minimum, excluded lines) instead of adding one boolean per endorsement.
- Store selected endorsements as a structured column on quotes for reporting. This needs a migration and DBA review, so it should be a separate ticket.
- Add a shared error display for the quote button in public/app.js so API failures are shown to the user.
