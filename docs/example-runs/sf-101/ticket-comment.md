SF-101 is ready for review. Brokers can now request TRIA terrorism coverage as an optional add-on when getting a quote.

What changed:
- The quote panel has a new "Add TRIA terrorism coverage" checkbox above Get quote. It is hidden for excess casualty and starts unticked for each submission.
- When ticked, the quote shows a separate "TRIA terrorism endorsement" line. The charge is 3% of the premium after minimum, with a $250 minimum. State premium tax applies to it too.
- When unticked, quotes are the same as before.

How to verify: open submission #1 (marine cargo, FL). Without the checkbox, the total is $19,332.50. With it ticked, the TRIA line is $570.00 and the total is $19,912.48. Open submission #8 (excess casualty) and confirm the checkbox is hidden.

Watch for: the tax on the total with TRIA may differ from a separate-tax calculation by one cent. This follows the approved method (ACT-2026-114). A malformed quote request still shows a generic server error rather than a clear message. That was already true for other requests and is not fixed here.

**Status:** ready for human review (branch `factory/SF-101-offer-tria-terrorism-coverage-as-an-opti`)
**Checks:** ✓ typecheck · ✓ unit (24/24) · ✓ e2e (4/4)
**Factory run:** `sf-101-0847`
