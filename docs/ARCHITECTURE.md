# Architecture

## The state machine

```mermaid
stateDiagram-v2
    [*] --> intake: factory start TICKET
    intake --> environment: ticket accepted (tracker → In Progress)
    environment --> design: worktree + DB from sanitized snapshot, baseline green
    design --> design: question ⇄ answer (≤ 12 turns)
    design --> awaiting_approval: proposal
    awaiting_approval --> design: developer asks for changes
    awaiting_approval --> tests: ◆ GATE 1 approved (protected paths approved by name)
    tests --> code: failing tests proven red, then hashed and locked
    code --> code: attempt fails → failures fed back (bounded)
    code --> verify: orchestrator's own checks green
    verify --> code: browser/full-suite failure (1 bounded round)
    verify --> review
    review --> code: high-confidence blocker/major (1 bounded round)
    review --> pr
    pr --> [*]: ◆ GATE 2 human review + merge (env torn down)
    design --> escalated: blocked by policy / turn cap
    code --> escalated: no progress · cap · budget · agent blocked
    tests --> escalated: tests not red / don't compile
    verify --> escalated: still failing after its fix round
    review --> escalated: no verdict · no budget · blockers survive fix rounds
    escalated --> tests: resume --from tests
    escalated --> code: resume (fresh attempts)
    escalated --> design: resume --from design (worktree reset)
```

Every transition is persisted (`.factory/runs/<id>/state.json`) and logged
(`ledger.jsonl`). `factory resume <run>` picks up from wherever a run stopped.

## Stages

| # | Stage | Who | Model | Input | Output | Verified by |
|---|---|---|---|---|---|---|
| 0 | Intake | orchestrator | none | ticket id | run record; ticket → In Progress | tracker adapter |
| 1 | Environment | orchestrator | none | sanitized snapshot | worktree outside the repo, Postgres container, deps, **green baseline** | typecheck + unit suite before any change |
| 2 | Design | design agent ⇄ developer | Opus | ticket, codebase, policy | `design.md`: acceptance criteria, files, scope, risks, out-of-scope | **human gate 1** + policy check of the requested scope |
| 3 | Tests | test-author agent | Sonnet | approved design | failing tests, one or more per criterion | orchestrator proves **red**, then hashes and locks |
| 4 | Code | coding agent | Sonnet | design, locked tests | implementation | orchestrator: diff gate + typecheck + unit, every attempt |
| 5 | Verify | orchestrator | none | the branch | full suite + Playwright against the run's DB | n/a (this *is* the verification) |
| 6 | Review | reviewer agent | Opus | design, diff, verify summary | rated findings with file:line evidence | high-confidence blockers go back for one fix round |
| 7 | PR | PR-writer agent + orchestrator | Haiku | everything above | PR body, ticket comment, factory record | **human gate 2**: review and merge |

### Why the roles are separate agents

- **The test author isn't the coder.** An agent that writes both the code and
  its tests tends to write tests its code passes. Separating them, and locking
  the tests, makes the tests an independent spec.
- **The reviewer has a fresh context.** It never sees the coder's reasoning, so
  it can't be talked into agreeing with it. It judges the diff against the
  design.
- **Each role has its own tools.** Design and review are read-only. The test
  author can only write tests. The PR writer has no tools at all.
- **Each role gets the right model.** Judgment-heavy roles get the strongest
  model, mechanical ones a cheaper one. Changing a role's model is one line in
  `factory.policy.yaml`.

### Why the orchestrator owns the loop

Agent harnesses can loop on their own, and in this pipeline they do, inside
each attempt (edit → test → fix). The orchestrator wraps that in an **outer**
loop it controls, because only something outside the agent can enforce:

- an independent pass/fail (its own runs of typecheck and the tests, not the
  agent's claim),
- a progress check across attempts (normalized failure signatures),
- budgets, wall-clock limits and the policy diff gate,
- a clean hand-off to a human when it stops.

The coder's session is resumed between attempts, so the agent keeps its context
and the prompt cache stays warm.

## Seams

```
factory/src/
  adapters/
    tracker/       TrackerAdapter       local · github · jira · azure-devops
    environment/   EnvironmentProvider  docker · aws (plan-only)
    runtime/       AgentRuntime         claude-code
    toolchain/     Toolchain            typescript
  policy-core.mjs  checkPath · checkCommand (shared by hook and diff gate)
  stages/          intake · design · tests · code · verify · review · pr
  pipeline.ts      the state machine
  context.ts       wiring + callAgent (budget pre-check, ledger)
  report.ts        the factory record (rendered by code, never by a model)
factory/hooks/guard.mjs   PreToolUse hook (fail-closed)
factory/prompts/          one markdown file per role
```

## Data flow for one agent call

```mermaid
sequenceDiagram
    participant S as Stage
    participant X as callAgent
    participant R as AgentRuntime (Claude Code)
    participant H as guard.mjs
    participant G as Diff gate
    participant L as Ledger
    S->>X: role, prompt, tools, schema
    X->>X: budget left? (stage, run)
    X->>R: claude -p --json-schema --max-budget-usd --settings(hook) --resume
    loop every tool call
        R->>H: tool + args
        H-->>R: allow / deny + reason (denials → ledger)
    end
    R-->>X: result: structured output, cost, tokens, session
    X->>L: agent_call event
    X-->>S: result
    S->>G: what actually changed since the stage began?
    G-->>S: violations reverted, locks verified
```

## Design decisions worth defending

| Decision | Alternative | Why |
|---|---|---|
| Worktrees **outside** the repo (`~/.software-factory/worktrees`) | Inside `.factory/` | Agents discover `CLAUDE.md`/`AGENTS.md` by walking up from their working directory. A worktree inside the repo would inherit the factory's own instructions, or worse, a parent project's |
| `--setting-sources project` | Default | The developer's personal settings and hooks must not change factory behavior |
| Postgres per run (container), restored from a dump | One shared dev DB | Isolation, parallel runs, and teardown is `docker rm` |
| Sanitize at snapshot time, fail closed | Mask in each run | Agents and developers never get a path to unmasked data |
| Structured output via JSON Schema | Parse prose | The orchestrator never guesses what an agent meant. When a model fails the schema, the run falls back to reading its prose for a `blocked` signal rather than losing it (this happened in testing) |
| Policy in YAML, enforced in plain JS | Prompt-only rules | See [GUARDRAILS.md](GUARDRAILS.md) |
| A deterministic orchestrator calling `claude -p` once per agent call | One long agent session that delegates to subagents; the Agent SDK in-process | The loop, the gates, the budgets and the ledger must not be negotiable by a model. A process per call also gives each role a clean context, its own tool surface and its own guard file, and keeps the runtime swappable. The cost is process start-up (about a second) and parsing the event stream, both negligible next to model time. The Agent SDK is the natural next step for the runtime adapter; it doesn't change the design |
| Tests by Sonnet, code by Sonnet | A different vendor or a bigger model for tests | Independence comes from separate context (the test author never sees the implementation, the coder never sees the test author's reasoning), tests derived from criteria a **human** approved, and an Opus reviewer that checks the tests themselves. Using a different model family is a config change if the metrics say it matters |
| The reviewer fails closed | Treat a missing verdict as "approve" | A PR implies review happened. No verdict, or no budget to review, is an escalation; after a fix round the code goes back to the reviewer whether or not it changed, and only a clean review reaches a PR. `resume` can't name a stage past a gate |
| Agents get an allowlisted environment | Inherit the developer's shell | A developer's shell holds cloud keys, tokens and database URLs. The agent and any code it runs get OS basics and harness auth only |
| Facts rendered by code | Let the PR agent write everything | Costs, gates and check results in a PR must be true, not plausible |

## Running it across many projects

The engine has no knowledge of the demo app. A search of `factory/src`, the
hook and the prompts finds no table name, path, port or domain term from
`target-app/`. Everything project-specific arrives through configuration:

| Belongs to the engine | Belongs to each project |
|---|---|
| The pipeline, stages, gates, loop, ledger | `factory.config.yaml`: repo, base branch, tracker, toolchain commands |
| The agent prompts (generic, per role) | `factory.policy.yaml`: writable and protected paths, PII columns, budgets |
| The hook and the policy engine | `AGENTS.md`: what the codebase is and how to work in it |
| The adapters | Its own test, typecheck, migrate and seed commands |
| **The org baseline policy** ([`factory/baseline.policy.yaml`](../factory/baseline.policy.yaml)) | Its canonical-database definition |

### What exists today

**The org baseline is real and enforced.** Every project policy is merged onto
it, and the merge only goes one way:

| Rule | Merge | So a project can't… |
|---|---|---|
| Denied paths, protected paths, denied command patterns | union | …un-deny `.env` by leaving it out of its own file |
| Allowed commands | narrowed to the org's list | …offer its agents `node -e` |
| Models | must be on the org's approved list, or the run refuses to start | …route company code to an unreviewed model |
| Loop limits, budgets | the lower value wins | …give itself a $500 run |

`factory policy:show` prints the effective policy and anything the baseline
overrode. Each run's ledger records the hash of both files, so an auditor can
tell exactly which rules governed a given change (from the baseline onward;
the three recorded runs predate it).
([`policy-merge.ts`](../factory/src/policy-merge.ts), unit-tested.)

**The packaging is still single-project.** The engine finds one
`factory.config.yaml` and one `factory.policy.yaml` at its own root. The
canonical database's `docker-compose.yml` is there too, and run history lives
in the engine checkout. Serving several projects today means one engine checkout
per project. That works, but it isn't the production shape.

### The production shape

```mermaid
flowchart LR
    subgraph ENG[Engine · versioned package or image]
      PIPE[pipeline · prompts · hook · adapters]
      BASE[org baseline policy]
    end
    subgraph A[repo: underwriting-api]
      A1[.factory/config.yaml<br/>.factory/policy.yaml<br/>AGENTS.md]
    end
    subgraph B[repo: claims-portal]
      B1[.factory/config.yaml<br/>.factory/policy.yaml<br/>AGENTS.md]
    end
    A1 --> PIPE
    B1 --> PIPE
    BASE -. strictest wins .-> PIPE
    PIPE --> L[(Shared ledger store<br/>team + program metrics)]
```

1. **The engine is a versioned package or container image.** Projects pin a
   version. An engine upgrade (new prompts, a new model default, a baseline
   change) is canaried on one project before the rest, like any dependency.
2. **Each repo carries a `.factory/` folder** with its config and policy. The
   hook already confines agents to the project, so agents can't edit that
   folder; a CODEOWNERS rule makes policy changes need the tech lead's review.
   This is the change from today: the engine reads config from the target repo
   instead of from its own root. About a day's work, mostly paths.
3. **The baseline stays with the engine**, owned by platform or security. A
   project team can tighten its own rules in a normal PR. Loosening the org's
   rules takes an engine release, which is a different review with different
   reviewers. That's the separation of duties an insurer needs.
4. **Ledgers ship to a shared store** (a table, a bucket), so `factory metrics`
   reports per team and across the program instead of per machine.
5. **Canonical databases are per project** and usually owned by a platform
   team: a nightly masked clone, which the environment provider restores per
   run ([AWS.md](AWS.md)).
