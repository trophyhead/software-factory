## typecheck: pass

```

> kestrel-ridge-target-app@0.1.0 typecheck
> tsc --noEmit


```

## unit: pass

```

> kestrel-ridge-target-app@0.1.0 test
> vitest run --reporter=default --reporter=json --outputFile.json=<repo>\.factory\runs\sf-102-dbad\unit-verify.json


 RUN  v5.1.2 ~/.software-factory/worktrees/sf-102-dbad/target-app

 ✓ tests/unit/term.test.ts (12 tests) 28ms
 ✓ tests/unit/rating.test.ts (4 tests) 4ms
 ✓ tests/unit/money.test.ts (3 tests) 3ms

 Test Files  3 passed (3)
      Tests  19 passed (19)
   Start at  12:41:19
   Duration  230ms (import 40%, tests 32%, transform 14%, worker 13%)

JSON report written to <repo>/.factory/runs/sf-102-dbad/unit-verify.json

```

## e2e: pass

```

> kestrel-ridge-target-app@0.1.0 e2e
> playwright test


Running 2 tests using 2 workers

  ✓  1 [chromium] › e2e\expiration.spec.ts:3:1 › AC9: new submission shows calendar-year expiration date (415ms)
  ✓  2 [chromium] › e2e\quote.spec.ts:3:1 › open a submission and get a quote (368ms)

  2 passed (3.8s)

```
