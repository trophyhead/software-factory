# Run report — sf-101-3438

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
