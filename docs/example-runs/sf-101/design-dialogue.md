
**Design agent** _(turn 1, questions)_:

## What I found

- **Rating lives in a protected file.** All premium math is in `computePremium` (`src/domain/rating.ts:55-69`): base → deductible credit → `subtotal` ("Premium after minimum", line 58) → state tax on `subtotal` (line 59) → total. Because the memo says tax applies to the TRIA charge, the natural change is right in this function. That file is **protected because the rating logic is filed with regulators, so changes need actuarial sign-off.**
- **Quote endpoint takes no body today.** `POST /api/submissions/:id/quote` (`src/app.ts:83-108`) reads everything from the submission row. We'd add an optional flag, e.g. `{ "triaTerrorism": true }`.
- **No schema change needed.** `quotes.breakdown` is `jsonb` (`db/migrations/001_init.sql:37`), and `insertQuote` stores whatever lines we give it (`src/db/repositories.ts:89-104`). A "TRIA terrorism endorsement" line is saved without a migration. `total_premium` already holds the total including tax.
- **UI:** the quote panel is `#detail-panel` (`public/index.html:27-35`), and `showDetail` already knows `s.line_of_business` (`public/app.js:48`), so it can hide or disable the checkbox for excess casualty. Seeded submissions 8, 12, 16 and 20 are excess casualty. Submission 1 is marine cargo in FL.

## Worked numbers (so we agree on the formula)
- **Sub #1** (marine cargo, FL, $5M limit, $50k deductible): subtotal $19,000 → TRIA 3% = **$570.00** → tax 1.75% × $19,570 = **$342.48** → total **$19,912.48** (today: $19,332.50).
- **Sub #19** (prof. liability, NY, $1M limit, $10k deductible): subtotal $6,000 → 3% = $180, so the **$250.00 minimum** applies → tax 3.6% × $6,250 = **$225.00** → total **$6,475.00** (today: $6,216.00).

## Decisions I need

**1. The protected rating file (this is the main one).**
- **A (recommended):** add an optional `triaTerrorism` input to `computePremium` in `rating.ts`. When it's off, the code takes the existing path unchanged. This needs your explicit approval for `src/domain/rating.ts` **and** actuarial sign-off. An underwriting memo is not the same thing as actuarial sign-off.
- **B:** leave `rating.ts` alone and add a new pure module (`src/domain/endorsements.ts`) that wraps `computePremium`'s output and reuses `statePremiumTaxRate`. This keeps the no-endorsement path identical by construction. But to be clear: **it is still a change to the filed premium calculation**. Moving it into another file avoids the path rule, not the reason for it. I'd only do B if actuarial has signed off on the TRIA rate and wants the filed base algorithm kept untouched.

Do you have actuarial sign-off? Which option should I use? If there's no sign-off, I'll mark this ticket blocked until there is.

**2. What is the 3% based on?** I'm assuming it's "Premium after minimum" (`subtotal`, after the deductible credit and the line minimum), as in the examples above. Or does the memo mean the raw base premium?

**3. How should tax appear?** Should we keep **one** "State premium tax" line, recomputed on subtotal + TRIA (recommended; it matches "applies like everything else")? Or keep the existing tax line unchanged and add a separate "State premium tax on TRIA" line? Rounding can differ by $0.01 between the two.

**4. Excess casualty.** I propose: the UI **hides** the checkbox for excess casualty, and the API returns **400** (`"TRIA endorsement is not available for excess_casualty"`) if the flag is sent anyway, rather than silently ignoring it. OK, or would you rather the UI show a disabled checkbox with a note?

1. Do you have actuarial sign-off for the TRIA rating change? Should I use Option A (edit the protected src/domain/rating.ts, needs your approval) or Option B (a new src/domain/endorsements.ts wrapping computePremium, which is still a filed-rating change in substance)?
2. Is the 3% based on 'Premium after minimum' (subtotal after deductible credit and line minimum), or on the raw base premium?
3. Should there be one State premium tax line recomputed on subtotal + TRIA (recommended), or the existing tax line unchanged plus a separate tax line for TRIA?
4. For excess casualty: hide the checkbox in the UI and reject triaTerrorism=true with a 400 from the API (recommended), or show a disabled checkbox with a note?

**Glenn Anderson:** 1) Yes: actuarial signed off on the TRIA rating as part of the underwriting memo (ref ACT-2026-114). Use Option A and edit rating.ts; I'll approve that path. 2) 3% of premium after minimum. 3) One state premium tax line, recomputed on subtotal + TRIA. 4) Hide the checkbox for excess casualty, and return 400 from the API.

**Design agent** _(turn 2, proposal)_:

## Proposed design: SF-101 TRIA endorsement

**Approvals recorded:** you've approved editing the protected `src/domain/rating.ts`, with actuarial sign-off under **ACT-2026-114**. No migration, no seed change and no new dependencies are needed.

### Rating (`src/domain/rating.ts`)
- `RatingInput` gets an optional field: `triaTerrorism?: boolean`.
- New exports: `TRIA_RATE = 0.03`, `TRIA_MIN_PREMIUM = 250`, `isTriaAvailable(line)` (false only for `excess_casualty`), and `triaPremium(subtotal) = max(roundCents(subtotal × 0.03), 250)`.
- When TRIA is selected:
  - a `"TRIA terrorism endorsement"` line goes in right after "Premium after minimum";
  - tax becomes `roundCents((subtotal + tria) × stateRate)`, still one tax line;
  - total becomes `roundCents(subtotal + tria + tax)`.
- When it's not selected, the code path, line list and numbers are identical to today.
- `PremiumResult` gets a `triaPremium` field, which is 0 when not selected. It isn't stored or returned by the API.
- `computePremium` throws if TRIA is requested for excess casualty. This is a backstop in case a caller skips the API check.
- A short comment citing ACT-2026-114 goes next to the constants.

### API (`src/app.ts`, `POST /api/submissions/:id/quote`)
- Optional JSON body `{ "triaTerrorism": boolean }`.
- If the flag is absent or `false`, behaviour is the same as today.
- If it isn't a boolean: **400** `{ errors: ["triaTerrorism must be a boolean"] }`.
- If it's `true` on excess casualty: **400** `{ error: "TRIA endorsement is not available for excess_casualty" }`.
- Order of checks: invalid id → 400; unknown submission → 404; then the TRIA checks. No quote row is written when a request is rejected.

### UI (`public/index.html`, `public/app.js`, `public/styles.css`)
- A checkbox labelled "Add TRIA terrorism coverage" (`data-testid="tria-checkbox"`, inside a wrapper with `data-testid="tria-option"`) goes in `#detail-panel` above "Get quote".
- `showDetail` hides the wrapper for excess casualty and un-ticks the box every time a different submission is selected.
- The quote request sends `{ triaTerrorism: true }` only when the box is ticked. The new breakdown line renders through the existing loop.

### Reference numbers (used in the tests)
| Case | Subtotal | TRIA | Tax | Total |
|---|---|---|---|---|
| Cyber FL $2M / $100k deductible | 15,300.00 | 459.00 | 275.78 | **16,034.78** (today 15,567.75) |
| Cyber OH $100k / $10k deductible (minimums apply) | 2,500.00 | **250.00** | 55.00 | **2,805.00** (today 2,550.00) |
| Seed sub #1, marine cargo FL | 19,000.00 | 570.00 | 342.48 | **19,912.48** (today 19,332.50) |

### Testing without a database
For the API tests I'll use `vi.mock` on `src/db/repositories.js` and send real HTTP requests to `createApp()` on an ephemeral port using Node's built-in `fetch`. That needs no new dependency, and `pg.Pool` doesn't connect until it's first used.

Reply **agree** to lock this in, or tell me what to change.
