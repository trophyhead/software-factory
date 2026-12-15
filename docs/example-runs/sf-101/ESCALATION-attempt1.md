# Run sf-101-0847 needs a human

**Stage:** code

**Why it stopped:** Coding agent reported it is blocked

The locked tests don't compile under the repo's strict tsconfig. tests/unit/quote-api.test.ts uses `insertQuote.mock.calls[0]` without a guard, so `args` is possibly undefined (lines 78, 79, 89, 90). tests/unit/rating.test.ts:99 uses `result.lines[3].amount`, which is possibly undefined. Both come from `noUncheckedIndexedAccess`, and the types involved come from vitest and the plain array type, not from my code. Fixing them means editing locked tests, which is forbidden, or weakening tsconfig strictness, which is outside the design. The fix needs someone with authority over the locked tests: add non-null assertions at `insertQuote.mock.calls[0]!` (lines 77 and 88 of quote-api.test.ts) and `result.lines[3]!.amount` (line 99 of rating.test.ts).

If the agent is right that the design or a locked test is wrong, amend the design:
npm run factory -- resume sf-101-0847 --from design
