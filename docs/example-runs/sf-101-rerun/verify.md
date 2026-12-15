## typecheck: pass

```

> kestrel-ridge-target-app@0.1.0 typecheck
> tsc --noEmit


```

## unit: pass

```

> kestrel-ridge-target-app@0.1.0 test
> vitest run --reporter=default --reporter=json --outputFile.json=<repo>\.factory\runs\sf-101-3438\unit-verify.json


[1m[30m[46m RUN [49m[39m[22m [36mv5.1.2 [39m[90m~/.software-factory/worktrees/sf-101-3438/target-app[39m

 [32m✓[39m tests/unit/rating.test.ts [2m([22m[2m10 tests[22m[2m)[22m[32m 8[2mms[22m[39m
 [32m✓[39m tests/unit/term.test.ts [2m([22m[2m4 tests[22m[2m)[22m[32m 4[2mms[22m[39m
 [32m✓[39m tests/unit/money.test.ts [2m([22m[2m3 tests[22m[2m)[22m[32m 3[2mms[22m[39m

[2m Test Files [22m [1m[32m3 passed[39m[22m[90m (3)[39m
[2m      Tests [22m [1m[32m17 passed[39m[22m[90m (17)[39m
[2m   Start at [22m 15:12:13
[2m   Duration [22m 228ms[2m (import 46%, worker 19%, transform 18%, tests 17%)[22m

JSON report written to <repo>/.factory/runs/sf-101-3438/unit-verify.json

```

## e2e: pass

```

> kestrel-ridge-target-app@0.1.0 e2e
> playwright test


Running 5 tests using 1 worker

  ok 1 [chromium] › e2e\quote.spec.ts:3:1 › open a submission and get a quote (322ms)
  ok 2 [chromium] › e2e\quote.spec.ts:16:3 › SF-101 TRIA API › AC7: excess casualty rejects TRIA; bad type rejected; false/no body ok (44ms)
  ok 3 [chromium] › e2e\quote.spec.ts:35:3 › SF-101 TRIA API › AC8: marine cargo quote with and without TRIA (26ms)
  ok 4 [chromium] › e2e\quote.spec.ts:53:3 › SF-101 TRIA UI › AC9: ticking TRIA adds the line and total; unticked has none (387ms)
  ok 5 [chromium] › e2e\quote.spec.ts:72:3 › SF-101 TRIA UI › AC10: option hidden for excess casualty and reset on switch (263ms)

  5 passed (4.1s)

```
