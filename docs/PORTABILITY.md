# Portability: other harnesses, models, trackers, stacks

The pipeline knows four adapter interfaces and one policy engine, and nothing
else. Each adapter is small enough to implement in an afternoon.

```mermaid
flowchart TB
    P[Pipeline<br/>state machine · gates · loop · budgets · ledger]
    P --> T[TrackerAdapter<br/>list · get · accept · comment · markInReview]
    P --> E[EnvironmentProvider<br/>initCanonical · snapshot · provision · destroy]
    P --> R[AgentRuntime<br/>run request → text + structured + cost]
    P --> TC[Toolchain<br/>install · typecheck · unit · e2e · migrate<br/>+ isTestFile · isPendingImplementation]
    P --> POL[policy-core.mjs<br/>checkPath · checkCommand]
    T --> T1[local ✓] & T2[GitHub ◐] & T3[Jira ◐] & T4[Azure DevOps ◐]
    E --> E1[Docker ✓] & E2[AWS plan ◐]
    R --> R1[Claude Code ✓] & R2[yours]
    TC --> TC1[TypeScript ✓] & TC2[Java · .NET · Python]
```

✓ exercised by the demo · ◐ implemented against the vendor's documented API or CLI, not exercised here

## Swapping the agent harness

`factory/src/adapters/runtime/types.ts` is the whole contract:

```ts
interface AgentRuntime {
  run(req: AgentRequest): Promise<AgentResult>;
}
// request: role, model, cwd, systemPrompt, prompt, tools, allowedCommands,
//          guardConfigPath, budgetUsd, resumeSessionId?, jsonSchema?, timeoutMs
// result:  ok, sessionId, text, structured, costUsd, tokens, turns, denials, stopReason
```

What carries over unchanged to another harness or model:

- **All the prompts.** They are plain markdown in `factory/prompts/`.
- **All the JSON Schemas** for structured output (`factory/src/schemas.ts`).
- **The policy engine and the diff gate.** They inspect files and git, not the
  agent.
- **The loop, the budgets, the ledger and the gates.** They live in the
  orchestrator.
- **`AGENTS.md`** in the target repo. It's the cross-vendor convention for
  agent instructions; the target's `CLAUDE.md` is a one-line `@AGENTS.md`
  import.

What a new runtime has to provide:

| Capability | Claude Code (this repo) | If the harness lacks it |
|---|---|---|
| Pre-tool-call hook | `PreToolUse` → `guard.mjs` | Wrap the tools yourself (most agent SDKs let you), or rely on the diff gate plus container isolation, which still hold |
| Structured final output | `--json-schema` | Ask for JSON and validate it in the adapter; retry once on a parse failure |
| Session resume | `--resume <id>` | Replay the message history (the design dialogue is short) |
| Spend ceiling | `--max-budget-usd` | Enforce it in the adapter from token usage |
| Tool allowlist | `--tools`, `--allowedTools` | Register only the tools the role needs |

### What is Claude Code-specific today

The intended seam is `adapters/runtime/claude-code.ts` (about 210 lines). A
few smaller things also lean on it, and each has a small fix:

| Leak | Where | What a new runtime does about it |
|---|---|---|
| Hook input format (`tool_name`, `tool_input.file_path`) | `factory/hooks/guard.mjs` (about 100 lines) | Translate its own hook payload into the same calls to `checkPath` / `checkCommand`, about 20–40 lines. The policy engine itself is unchanged |
| Tool names (`Read`, `Grep`, `Glob`, `Edit`, `Write`, `Bash`) | the `tools` list in the stage files | Map them to its own tools inside the adapter. They describe capabilities: read, search, edit, run an allowlisted command |
| Model names (`opus`, `sonnet`, `haiku`) | `models:` in `factory.policy.yaml` | Treat them as tiers (judgment, standard, fast) and map each to the harness's own models |
| Cost, token and denial counts | `AgentResult` | Report what the harness exposes. Budgets need at least token usage, which every model API returns |

### If a harness has no pre-tool hook

Two of the four guardrail layers don't depend on the agent at all, and they
still hold:

| Layer | Needs the harness? | Without a hook |
|---|---|---|
| 1. Hook before each tool call | **Yes** | Gone. Wrap the tools in the adapter instead if the SDK allows it |
| 2. Diff gate after each stage | No: it reads git | Still reverts any forbidden write and restores locked tests |
| 3. Isolation (worktree, run database, masked data, container) | No | Unchanged |
| 4. Branch protection and the human merge | No: it's the Git host | Unchanged |

What you lose without layer 1 is **prevention of reads and commands**: the diff
gate catches forbidden *writes* after the fact, but it can't un-read a file or
un-run a command. That's why the production design puts the agent inside the
per-run container: with no hook, the container becomes the read and network
boundary.

## Swapping the tracker

Set `tracker.kind` in `factory.config.yaml`. Credentials come from environment
variables (`${JIRA_API_TOKEN}`) and are never written into the config file. A
new tracker is one class with five methods.

What the factory writes to the ticket, whatever the tracker:

| When | What | Why it's on the ticket |
|---|---|---|
| Run starts | Status → In Progress, assigned to the developer | The board shows who has it |
| Design approved | The approved design: summary, approach, acceptance criteria, files to change, **who approved it and when**, any protected-path exceptions with the policy reason, and the design's hash | The tracker is where a product owner, tester or auditor looks for what was decided. The run folder is not |
| Run stops | Which stage, why, the agent's diagnosis or routing table, the next step, and the spend so far | A stopped run is visible on the board without opening a terminal |
| PR ready | What changed, what users will notice (before → after), how to verify, what to watch for, check results; status → In Review | Testers and support get a plain-language note, not a diff |

On GitHub the PR also says `Closes #<issue>`, so merging the PR closes the
ticket. A tracker outage never fails a run: every comment is also in the run's
ledger and files.

## Swapping the stack

The demo target is TypeScript + Postgres. Neither is assumed by the pipeline:

- **Language:** implement `Toolchain`. For Java that means `mvn -q compile`,
  `mvn test` (parse Surefire XML for test ids), a Selenium/Playwright-Java suite,
  and Flyway/Liquibase for `migrate`. For .NET: `dotnet build`, `dotnet test
  --logger trx`, Playwright for .NET, EF migrations. `isTestFile()` changes to
  match the naming convention.
- **Database:** implement `EnvironmentProvider`. See
  [ADAPTING.md](ADAPTING.md) for Oracle.
- **Policy paths:** they're globs relative to the project root, so a Java
  layout (`src/main/java/**`, `src/test/java/**`) is a config change.
