# Run report — sf-102-dbad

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
| Code attempts | 1 in build 2 (3 across all builds) |
| Verification | ✓ typecheck · ✓ unit (19/19) · ✓ e2e (2/2) |
| Independent review | approve · 1 nit · fix rounds: 0 |
| Guardrail events | 4 tool call(s) blocked by policy |

### Code loop

| Build | Attempt | Typecheck | Unit | Failures |
|---|---|---|---|---|
| 1 | 1 | ✓ | ✗ | tests/unit/term.test.ts › computeExpirationDate (SF-102) AC7: term is 365 or 366 days, 366 exactly when it contains a Feb 29 |
| 1 | 2 | ✓ | ✗ | tests/unit/term.test.ts › computeExpirationDate (SF-102) AC7: term is 365 or 366 days, 366 exactly when it contains a Feb 29 |
| 2 | 1 | ✓ | ✓ | - |

### Escalations

| Stage | Reason |
|---|---|
| code | No progress: the same failures repeated 2 times in a row |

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
| pr | haiku | 1 | 9K / 2K | 11s | <$0.01 |
| **Total** | | 10 | | | **$5.78** |

<sub>Costs are API list-price equivalents reported by the harness. Human gates: design=approved, design=approved.</sub>
