## typecheck: pass

```

> kestrel-ridge-target-app@0.1.0 typecheck
> tsc --noEmit


```

## unit: pass

```

> kestrel-ridge-target-app@0.1.0 test
> vitest run --reporter=default --reporter=json --outputFile.json=<repo>\.factory\runs\sf-101-0847\unit-verify.json


 RUN  v5.1.2 ~/.software-factory/worktrees/sf-101-0847/target-app

 ✓ tests/unit/rating.test.ts (11 tests) 7ms
 ✓ tests/unit/term.test.ts (4 tests) 4ms
 ✓ tests/unit/money.test.ts (3 tests) 3ms
 ✓ tests/unit/quote-api.test.ts (6 tests) 61ms

 Test Files  4 passed (4)
      Tests  24 passed (24)
   Start at  12:49:14
   Duration  420ms (import 60%, tests 24%, transform 8%, worker 7%)

JSON report written to <repo>/.factory/runs/sf-101-0847/unit-verify.json

```

## e2e: pass

```

> kestrel-ridge-target-app@0.1.0 e2e
> playwright test


Running 4 tests using 1 worker

  ✓  1 [chromium] › e2e\quote.spec.ts:3:1 › open a submission and get a quote (345ms)
  ✓  2 [chromium] › e2e\quote.spec.ts:13:1 › AC10: ticking TRIA adds the endorsement row and updates the total (326ms)
  ✓  3 [chromium] › e2e\quote.spec.ts:26:1 › AC11: unticked TRIA leaves the quote unchanged (280ms)
  ✓  4 [chromium] › e2e\quote.spec.ts:36:1 › AC12: TRIA option is hidden for excess casualty and reset on switching (330ms)

  4 passed (4.6s)

```
