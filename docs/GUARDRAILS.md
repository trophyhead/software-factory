# Guardrails

> The question a security team or a regulator asks is not "is the AI good?" but
> "what stops it when it isn't?" This page is the answer.

## Principle: enforce, don't instruct

A prompt that says "don't edit the rating tables" is a request. The factory turns
every rule into something that is **checked by code at the moment of action**,
and then checked **again** after the fact by a different mechanism. Prompts
still describe the rules, because an agent that knows the boundary wastes fewer
attempts hitting it, but no rule depends on the model obeying.

## The four layers

```mermaid
flowchart LR
    A[Agent wants to<br/>edit / run / read] --> H{1. Harness hook<br/>guard.mjs}
    H -- deny --> X[Blocked + reason<br/>shown to agent<br/>+ ledger entry]
    H -- allow --> D[Change lands<br/>in worktree]
    D --> G{2. Diff gate<br/>orchestrator}
    G -- violation --> R[Reverted<br/>+ fed back]
    G -- clean --> C[Commit on<br/>run branch]
    C --> B{4. Branch protection<br/>on the remote}
    B --> M[Human merges]
    subgraph ISO["3. Isolation"]
      D
      C
    end
```

| Layer | Where | Catches | Survives a different harness/LLM? |
|---|---|---|---|
| **1. Hook** | `factory/hooks/guard.mjs`, run by the harness before **every** tool call | Writes to protected/denied/out-of-scope paths, edits to locked tests, disallowed commands, reads outside the project or of secrets | Harness-specific wiring (the hook file, about 100 lines), same policy code |
| **2. Diff gate** | `factory/src/policy.ts` → `diffGate()` after every agent stage | Anything that reached disk by any route: an unexpected tool, a bug in layer 1, a shell trick. Violations are **reverted** before commit; locked-test tampering is restored | **Yes.** It inspects `git diff`, not the agent |
| **3. Isolation** | Per-run git worktree **outside** the repo; per-run database container restored from a **sanitized** snapshot | Blast radius: a run can only damage its own branch and its own throwaway data | Yes |
| **4. Branch protection** | The Git host (GitHub/Azure Repos) | Agents never hold a credential that can merge. The orchestrator pushes a run branch and opens a **draft** PR; a human merges | Yes |

Layers 1 and 2 share one implementation, `factory/src/policy-core.mjs` (plain
JavaScript, zero dependencies, unit-tested), so the "before" check and the
"after" check can't drift apart.

## What the policy says

Everything lives in [`factory.policy.yaml`](../factory.policy.yaml). That file
sits outside the target project, where the hook confines every agent, so no
agent can read or edit it, and it changes only through a reviewed PR.
It's merged onto the org baseline that ships with the engine
([`factory/baseline.policy.yaml`](../factory/baseline.policy.yaml)), and a
project can only tighten that: see
[running it across many projects](ARCHITECTURE.md#running-it-across-many-projects). That gives governance a history: every loosening or tightening of
the rules is a diff with an author and a reviewer.

| Rule | Example in the demo | Effect |
|---|---|---|
| `paths.writable` | `src/**`, `tests/**`, `e2e/**`, `public/**` | Anything else is not writable |
| `paths.protected` | `src/domain/rating.ts` (regulator-filed rating logic), `db/migrations/**` (DBA review) | Blocked **unless the developer explicitly approved that path during design**, by typing it. The approval is recorded with who and when |
| `paths.denied` | `**/.env*`, keys, `package-lock.json`, `.github/**` | Never readable or writable by an agent's tools or command arguments, in any spelling a case-insensitive filesystem accepts (`.ENV`, `.env.`). A search over a denied folder is refused. No exception is possible. (Code the agent writes is another matter: threat model, item 1) |
| `paths.stageOwned` | `tests/**` belongs to the tests stage | The test author can write *only* tests; the coder can't change locked ones |
| `commands.allowed` | `npm test`, `npm run typecheck`, `git diff` … | Prefix allowlist; everything else is denied. **Every path argument gets the same check as the Read tool**, so `git show HEAD:.env` or `ls ../` is refused just as `Read .env` is. Agents read files through the path-checked Read/Grep/Glob tools; shell `cat` and `grep` aren't offered |
| *(built in)* | `&` `;` `\|` `>` `<` `` ` `` `$` `*` `?` `[` line breaks | Chaining, pipes, redirects, substitution, variables and globs are denied by the engine itself, so a policy edit can't re-open them. A variable or glob would expand into a path the argument check never sees |
| `commands.deniedPatterns` | `curl` `git push` `npm install` `psql` `DATABASE_URL` | Denied even after an allowed prefix |
| `data.pii` | `insureds.contact_email` etc. | Masked when the canonical DB is snapshotted. The snapshot **fails closed**: if any listed column still holds an unmasked value, no snapshot is written |

Try it: `npm run factory -- policy:check src/domain/rating.ts --stage code`

## Stage permissions

Each stage gets its own resolved rule set (`.factory/runs/<id>/guard.<stage>.json`)
and its own tool surface:

| Stage | Model | Tools | Writes | Commands |
|---|---|---|---|---|
| design | Opus | Read, Grep, Glob | none (read-only) | none |
| tests | Sonnet | + Edit, Write, Bash | `tests/**`, `e2e/**` only | test/typecheck/git-read |
| code | Sonnet | + Edit, Write, Bash | writable paths, approved protected paths, **not** locked tests | test/typecheck/git-read |
| review | Opus | Read, Grep, Glob, Bash | none (read-only) | `git diff/log/show` only |
| pr | Haiku | none | none | none |

## Tests can't be weakened

The most common way an unsupervised coding loop "succeeds" is by changing the
test. The factory blocks that for the tests that encode the acceptance criteria, in three ways:

1. A **separate agent** writes tests from the approved acceptance criteria
   *before* any implementation exists.
2. The orchestrator runs them and **proves they fail** against today's code. A
   test that passes before the fix tests nothing; the test author gets up to
   three attempts, then the run escalates. (Browser-only tests can't be proven
   red without the full environment; the record says "red confirmed: no".)
3. The test files are **hashed and locked**. The hook refuses edits; the diff
   gate re-verifies the hashes after every attempt and restores any change.

What stays open: the coder may still edit *other* test files (existing
regression tests, shared helpers) and add new ones. Those changes are in the
diff the reviewer reads and the human merges; they aren't locked.

## Loop safeguards

The code loop is owned by the orchestrator, not the agent, and it stops on the
**first** of:

| Stop condition | Default | Why |
|---|---|---|
| Success | typecheck + full unit suite green, diff gate clean | Verified by the orchestrator, never by the agent's own claim |
| Iteration cap | 4 attempts (+2 for a verify/review fix round) | A hard ceiling |
| **No progress** | The same failure signature 2× in a row | The cheapest, most effective guard against an agent thrashing. Signatures are normalized (test ids, compiler error codes, no line numbers) |
| Budget | Per stage, per run, per developer per day | See below |
| Wall clock | 20 min per agent call | Catches a hang |
| Agent says "blocked" | — | The coder is told that a policy block is information, not an obstacle to route around |

Every stop that isn't success produces an `ESCALATION.md`: what was tried, the
failures from each attempt, and the next step for a human.

## Budgets

Costs are API list-price equivalents, reported by the harness for every call and
written to the run ledger. On a flat-rate subscription they still matter: they're
what the factory costs at team scale.

| Scope | Default | On breach |
|---|---|---|
| Per agent call | Whatever is left of the stage/run allowance | Passed to the harness as a hard ceiling (`--max-budget-usd`) |
| Per stage | design $4 · tests $3 · code $8 · review $4 · pr $0.50 | Stage stops and escalates. Review fails closed: no budget or no verdict means no PR |
| Per run | $15 | Warning at 80%, stop at 100% |
| Per developer per day | $75 | New runs refused, with the reason |
| Org per month | *(platform-level)* | Belongs in the API gateway or the provider console, where it can't be bypassed by running the CLI by hand |

Model routing is the biggest cost lever: Opus only where judgment matters
(design, review), Sonnet for the tests and code stages, Haiku for prose. Prompt
caching is on by default in Claude Code and keeps the large, repeated codebase
context cheap across turns.

## Fail closed, everywhere

| Point | If it can't decide | 
|---|---|
| Hook | Any error in `guard.mjs`, including failing to load the policy module, blocks the call. Any tool it doesn't know (MCP, web, sub-agents) is denied. If the harness can't start the hook at all (no `node` on PATH), the harness, not the factory, decides; a production deployment should verify the hook with a canary call before each run |
| Snapshot | Any surviving PII value means no snapshot |
| Review | Out of budget, or no structured verdict → escalation, not a PR. Only a **clean review of the current commit** reaches a PR: after a fix round the code goes back to the reviewer even if the coder changed nothing and disputed the finding instead (the reviewer sees its rebuttal). Blocking findings that survive the fix rounds escalate |
| Agent environment | Agents get an allowlisted environment (OS basics + harness auth), not the developer's shell. The orchestrator's own checks, which run the code agents wrote, get even less: OS basics plus the run's own database URL. Cloud keys, tokens and database URLs in the developer's environment never reach an agent or the test code it runs |

## Threat model: what this does not stop (yet)

Stated plainly, because a reviewer will find these anyway:

1. **Agent-written code runs on the developer's machine.** The coder writes
   `src/` and `tests/`, then runs `npm test`, so it can execute code it wrote.
   The hook controls *which commands* run, not *what that code does*. The
   scrubbed environment removes the credentials that code could steal; it does
   not stop it reading files the OS user can read or opening a network
   connection. **The production answer** is to run the agent and its test runs
   inside the per-run container (no egress except the model API, no host
   mounts beyond the worktree). Layer 3 already provisions that container for
   the database; extending it to the agent is configuration, not redesign.
2. **Approval identity is self-asserted.** The approver of a protected path is
   the git-configured name of whoever typed it. In production that approval
   comes from the tracker (a named actuarial or DBA approver on the ticket),
   with the CLI as the demo path. Separation of duties is a tracker workflow,
   not something to reinvent here.
3. **The diff gate sees tracked and untracked files, not gitignored ones**
   (`node_modules/`, build output). The orchestrator's own checks run in the
   same worktree, so tampering there could affect them. Container isolation
   (1) closes this too.
4. **Git can read beyond the paths it's given.** `git log -p` and `git show
   <commit>` print whole commits, including files that are denied today or
   deleted secrets in history, and `git show HEAD:<path>` resolves from the
   repository root, which in a monorepo is wider than the project. The
   container fix (1) plus a shallow, project-only clone closes it; until then,
   keep secrets out of history, which you should anyway.
5. **Search inside a folder can include individual denied files.** A search
   over a folder that is denied as a whole is refused, and a search filtered to
   denied files is refused, but a plain search of `src/` reads whatever is in
   it. Denied files belong outside the source tree.
6. **Approval and budget identity is the git name on this machine.** Both come
   from the tracker in a shared deployment (see 2).
7. **Semantic workarounds.** Path rules can't see that regulated math moved to
   a writable file. That is the design agent's and reviewer's job, and the
   human merge's. It is judgment, not enforcement.

## Audit trail

Per run, in `.factory/runs/<id>/`:

- `ledger.jsonl`: every stage start/end, agent call (model, tokens, cost,
  duration, blocked calls), check result, gate decision, guard denial, diff-gate
  result and escalation, timestamped
- `design-dialogue.md`: the full design conversation
- `design.md`: the approved design, with its sha256 recorded at approval
- `transcript.<stage>.<n>.jsonl`: the raw agent event stream
- `guard.<stage>.json`: the exact rules in force for that stage
- `PR.md`, `ticket-comment.md`, `review.json`, `verify.md`
