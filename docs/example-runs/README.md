# Example runs

Unedited artifacts from real runs of the factory against the demo app, exported
with `npm run factory -- export <run>`. Only machine-local paths were scrubbed.

| Run | Outcome | Start here |
|---|---|---|
| [`sf-102/`](sf-102/) | Bug fixed. The first build escalated on a contradictory acceptance criterion; the design was amended and the rebuild went green on the first attempt | [`design-dialogue.md`](sf-102/design-dialogue.md) → [`ESCALATION-attempt1.md`](sf-102/ESCALATION-attempt1.md) → [`PR.md`](sf-102/PR.md) |
| [`sf-101/`](sf-101/) | Feature built with a protected path approved by name. The first build escalated because the locked tests didn't compile under strict settings; the tests stage was re-run | [`design-dialogue.md`](sf-101/design-dialogue.md) → [`ESCALATION-attempt1.md`](sf-101/ESCALATION-attempt1.md) → [`PR.md`](sf-101/PR.md) |
| [`sf-101-rerun/`](sf-101-rerun/) | The same ticket re-run on the current engine, after both red-team rounds. Built on the first attempt; a browser test then failed in verify, one bounded fix round made it green; the reviewer found two minor test gaps. $3.43. Its ledger records the policy versions in force, and a chained shell command the test author tried that the guard blocked | [`design-dialogue.md`](sf-101-rerun/design-dialogue.md) → [`ticket-comment.md`](sf-101-rerun/ticket-comment.md) → [`PR.md`](sf-101-rerun/PR.md) |
| [`sf-103/`](sf-103/) | Nothing built, on purpose. Routed to actuarial, filings, DBA, privacy and security | [`design-dialogue.md`](sf-103/design-dialogue.md) → [`ESCALATION.md`](sf-103/ESCALATION.md) |

## What each file is

| File | Contents |
|---|---|
| `design-dialogue.md` | The full design conversation, turn by turn |
| `design.md` | The approved design: the contract every later stage was held to |
| `ESCALATION*.md` | Why a build stopped and what a human should do next |
| `PR.md` | The pull request body: prose by the PR agent, factory record by code |
| `ticket-comment.md` | What was written back to the ticket |
| `review.json` | The independent reviewer's structured findings |
| `verify.md` | Output of the orchestrator's own typecheck, unit and browser runs |
| `run-report.md` | The factory record on its own: gates, attempts, guardrail events, cost |
| `ledger.jsonl` | Every event, timestamped: agent calls with model, tokens and cost; checks; gates; blocked actions |
| `change.patch` | The resulting diff against the base commit |

## What these runs found in the factory itself

Running it for real surfaced four gaps in the factory. Each is now fixed, and
the fix is in the code:

1. **Structured output can fail while the prose is clear.** In SF-102's first
   build, the coder's JSON report failed schema validation five times, but its
   text said "Status: blocked, the locked test contradicts AC4". The
   orchestrator now falls back to the prose for a `blocked` signal
   (`stages/code.ts`), so a format error can't hide a real escalation.
2. **"Red" has to be red for the right reason.** In SF-101's first build, the
   locked tests failed, but partly because they didn't compile under the repo's
   strict TypeScript settings, which no implementation could fix. The tests stage
   now typechecks the new tests before locking them. Only "doesn't exist yet"
   errors are accepted (`stages/tests.ts`).
3. **The reviewer was told to re-run checks it isn't allowed to run.** It now
   receives the orchestrator's verification results and spends its effort on
   what tests can't see (`prompts/reviewer.md`).
4. **Windows caps a command line at 32K characters.** SF-101's review stage
   crashed at 17:49:21 with `spawn ENAMETOOLONG` (see its `ledger.jsonl`): the
   reviewer's system prompt carried the whole diff on the command line. The run
   was resumed 28 seconds later and finished normally. Prompts now go to the
   harness as files (`--append-system-prompt-file`), so their size doesn't
   matter. That resume is part of SF-101's 9 minutes.

In every case the guardrails held. The coder refused to edit locked tests
or weaken the compiler settings, and stopped with a precise diagnosis instead.
