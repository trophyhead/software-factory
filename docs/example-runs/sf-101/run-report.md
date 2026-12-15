# Run report — sf-101-0847

## Factory record

| | |
|---|---|
| Ticket | SF-101: Offer TRIA terrorism coverage as an optional endorsement on quotes |
| Developer | Glenn Anderson |
| Run | `sf-101-0847` · branch `factory/SF-101-offer-tria-terrorism-coverage-as-an-opti` |
| Environment | docker · sf-run-sf-101-0847 · snapshot `sanitized-20261215T173401` (PII masked: insureds.contact_name, insureds.contact_email, insureds.contact_phone, insureds.tax_id) |
| Design approval | Glenn Anderson · 2026-12-15 17:44 UTC · cli · sha256 `461daf3352bd` |
| Protected paths approved | `src/domain/rating.ts` |
| Design dialogue | 2 turn(s) |
| Tests written first | `e2e/quote.spec.ts`, `tests/unit/rating.test.ts`, `tests/unit/quote-api.test.ts` · red confirmed: yes |
| Code attempts | 1 in build 2 (2 across all builds) |
| Verification | ✓ typecheck · ✓ unit (24/24) · ✓ e2e (4/4) |
| Independent review | approve · 1 minor, 1 nit · fix rounds: 0 |
| Guardrail events | 5 tool call(s) blocked by policy |

### Code loop

| Build | Attempt | Typecheck | Unit | Failures |
|---|---|---|---|---|
| 1 | 1 | ✗ | ✓ | tests/unit/quote-api.test.ts TS18048<br>tests/unit/quote-api.test.ts TS18048<br>tests/unit/quote-api.test.ts TS18048 |
| 2 | 1 | ✓ | ✓ | - |

### Escalations

| Stage | Reason |
|---|---|
| code | Coding agent reported it is blocked |
| review | orchestrator error |

### Review findings

| Severity | Confidence | Finding | Location |
|---|---|---|---|
| minor | medium | Malformed JSON on the quote route returns 500 'internal error' instead of 400 | `src/app.ts:123` |
| nit | high | The UI repeats the TRIA availability rule from isTriaAvailable | `public/app.js:69` |

### Guardrail events

| Stage | Tool | Target | Rule |
|---|---|---|---|
| tests | Bash | `cat >> tests/unit/rating.test.ts <<'EOF'  describe("TRIA terrorism end` | command-pattern |
| tests | Bash | `cat >> e2e/quote.spec.ts <<'EOF'  test("AC10: ticking TRIA adds the en` | command-pattern |
| tests | Bash | `cd . && python3 - <<'EOF' p='tests/unit/rating.test.ts' s=open(p).read` | command-pattern |
| review | Bash | `git -C "~/.software-factory/worktrees/sf-101-0847/target-` | command-not-allowed |
| review | Bash | `git -C "~/.software-factory/worktrees/sf-101-0847/target-` | command-not-allowed |

### Cost ledger

| Stage | Model | Calls | Tokens in / out | Agent time | Cost (API list) |
|---|---|---|---|---|---|
| design | opus | 2 | 380K / 14K | 122s | $2.07 |
| tests | sonnet | 2 | 763K / 19K | 111s | $0.78 |
| code | sonnet | 3 | 672K / 12K | 83s | $1.28 |
| review | opus | 1 | 353K / 5K | 48s | $0.67 |
| pr | haiku | 1 | 11K / 3K | 13s | <$0.01 |
| **Total** | | 9 | | | **$4.81** |

<sub>Costs are API list-price equivalents reported by the harness. Human gates: protected-path=approved, design=approved.</sub>
