
**Design agent** _(turn 1, questions)_:

## What I found

- **All premium math is in `src/domain/rating.ts`, which is a protected path.** `computePremium` (`src/domain/rating.ts:55-69`) works out the subtotal as base premium, minus the deductible credit, floored at the minimum premium (line 58). It then applies state tax to that subtotal (line 59) and builds a 4-line breakdown (lines 62-67). Because the TRIA premium has to be taxed, the change belongs in this function.
- The quote endpoint `POST /api/submissions/:id/quote` (`src/app.ts:83-108`) reads no request body today. It calls `computePremium` and saves the `lines` array as the `breakdown` jsonb (`src/db/repositories.ts:89-104`).
- **No schema change needed.** The `quotes` table (`db/migrations/001_init.sql:31-39`) stores `breakdown` as jsonb and `total_premium` as a number, so a TRIA line and the higher total fit as they are. The one thing we can't record is whether TRIA was elected, except by its line in the breakdown.
- **No seed change needed** if the 3% rate and the $250 minimum are constants in the domain code rather than rows in `rating_factors`.
- The UI is `public/index.html:27-35`, with the "Get quote" button in the detail panel, and `public/app.js:73-84`. The panel already knows the submission's `line_of_business`, so it can hide the checkbox for excess casualty.
- Existing tests: `tests/unit/rating.test.ts` (which checks for 4 lines) and `e2e/quote.spec.ts`.

## Guardrail: `src/domain/rating.ts` is protected
Rating logic is filed with regulators, and policy says changes to it need actuarial sign-off. TRIA could go in a new file such as `src/domain/terrorism.ts` that wraps `computePremium` and rebuilds the tax line. **I don't recommend that.** It gets past the path guard, but it is still a new rating rule that changes the filed premium, so it would go against why the policy exists. It would also copy the tax calculation into a second place. My recommendation is to change `computePremium` in `rating.ts`, which needs your approval and a reason I can record, such as the underwriting memo plus actuarial sign-off.

## Proposed behaviour (please check the numbers)
- New optional input `terrorism?: boolean` (default off). If it's off, the output stays exactly as today: same 4 lines, same totals.
- If it's on: TRIA premium = `max(roundCents(0.03 × subtotal), 250)`. It appears as its own line, **"TRIA terrorism endorsement"**, after "Premium after minimum" and before the tax line. The tax is then one line computed on `subtotal + TRIA`.
- Example, submission #2 (cyber, TX, $2M limit, $25k deductible): subtotal $17,000.00, TRIA $510.00, tax 1.6% × $17,510 = $280.16, **total $17,790.16**. The total today is $17,272.00.
- Minimum example (cyber, OH, $100k limit, $10k deductible): subtotal $2,500.00, 3% is $75 so TRIA is raised to **$250.00**, tax 2% × $2,750 = $55.00, **total $2,805.00**.
- API: the request body becomes `{ "terrorism": true }`. If there is no body or the flag is false, the result is the same as today.
- UI: a "Add TRIA terrorism coverage" checkbox goes next to "Get quote". It starts unchecked each time a submission is selected.

## Questions

1. Do you approve changing the protected file src/domain/rating.ts (computePremium)? If so, what reason should I record — for example, that actuarial has signed off on the TRIA memo, or that sign-off will happen at PR review? If not, I'll return this as blocked rather than routing around the guard with a wrapper module.
2. Is "pre-tax premium" the 'Premium after minimum' subtotal (after the deductible credit and the minimum premium)? With that reading, a $2,500 minimum-premium cyber policy pays the $250 TRIA minimum.
3. For tax, should there be one state tax line computed on (subtotal + TRIA), as I recommend, or a separate 'State premium tax on TRIA' line? Splitting it can make the total differ by 1 cent because of rounding.
4. For excess casualty, should the API reject terrorism:true with a 400 error and the UI hide the checkbox (my recommendation), or should the UI show it disabled with a note like 'Not available for excess casualty'?

**Glenn Anderson:** 1) Yes, I approve changing src/domain/rating.ts. Record: actuarial signed off on the TRIA rating in the underwriting memo, ref ACT-2026-114. 2) Yes, 3% of premium after minimum. 3) One state tax line on subtotal + TRIA. 4) Hide the checkbox for excess casualty and return 400 from the API.

**Design agent** _(turn 2, proposal)_:

## Proposed design: SF-101, TRIA terrorism endorsement

Your answers are built in, and the change to the protected file is recorded with ref **ACT-2026-114**.

### Calculation (`src/domain/rating.ts`)
- `RatingInput` gets an optional `terrorism?: boolean`. Leaving it out or setting it to `false` keeps today's behaviour exactly.
- New constants `TRIA_RATE = 0.03` and `TRIA_MIN_PREMIUM = 250`.
- New `isTerrorismEligible(line)`: false for `excess_casualty`, true for the other lines.
- New `terrorismPremium(subtotal)` = `max(roundCents(0.03 × subtotal), 250)`.
- `computePremium` when TRIA is elected:
  1. Subtotal is unchanged.
  2. TRIA = `terrorismPremium(subtotal)`.
  3. Tax = `roundCents((subtotal + TRIA) × state rate)`.
  4. Total = `roundCents(subtotal + TRIA + tax)`.
- The breakdown then has 5 lines, with **"TRIA terrorism endorsement"** between "Premium after minimum" and the state tax line.
- `PremiumResult` gets a new `terrorismPremium` field (0 when TRIA isn't elected).
- If someone asks for TRIA on excess casualty, `computePremium` throws an error. This is a second line of defence behind the API check.

### API (`src/app.ts`)
- `POST /api/submissions/:id/quote` accepts an optional `{ "terrorism": boolean }` body.
- If `terrorism` is present but not a boolean, the API returns 400 `{ errors: ["terrorism must be a boolean"] }`.
- If `terrorism: true` is sent for an excess casualty submission, it returns 400 `{ error: "TRIA terrorism endorsement is not available for excess_casualty" }` and doesn't save a quote.
- The `quotes` table and the repository functions are unchanged. The TRIA line is saved inside `breakdown`, and the saved total includes it.

### UI (`public/index.html`, `public/app.js`)
- A checkbox labelled "Add TRIA terrorism coverage" (`data-testid="tria-checkbox"`) goes inside a wrapper (`data-testid="tria-option"`) next to "Get quote".
- The wrapper is hidden when the selected submission is excess casualty.
- The checkbox is cleared every time a submission is selected. "Get quote" sends `{ terrorism: <checked> }`.

### Example numbers (these are the test values)
| Case | Subtotal | TRIA | Tax | Total |
|---|---|---|---|---|
| Cyber TX, $2M limit, $25k deductible | 17,000.00 | 510.00 | 280.16 | **17,790.16** (today 17,272.00) |
| Prof. liability NY, $3M limit, $50k deductible | 17,100.00 | 513.00 | 634.07 | **18,247.07** |
| Cyber OH, $100k limit, $10k deductible (minimum premium) | 2,500.00 | 250.00 (minimum) | 55.00 | **2,805.00** |
| Seed submission #1, marine cargo FL | 19,000.00 | 570.00 | 342.48 | **19,912.48** (today 19,332.50) |

If this looks right, say so and I'll mark it agreed.
