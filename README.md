<div align="center">

# software-factory

**A governed AI software factory: ticket in, reviewed pull request out.**<br/>
Developers own the design and the merge. Agents do the work in between, inside
guardrails that are enforced by code, not requested in prompts.

<sub>TypeScript orchestrator · Claude Code (headless) agents · Docker + Postgres per run · Playwright · Jira / Azure DevOps / GitHub adapters</sub>

</div>

---

## In thirty seconds

A developer picks up a ticket. The factory gives it its own branch, worktree and
database (restored from a **PII-masked** copy of the canonical one), then:

```mermaid
flowchart LR
    T([Ticket<br/>Jira · ADO · GitHub]) --> E[Isolated env<br/>worktree + DB]
    E --> D[Design dialogue<br/><i>agent ⇄ developer</i>]
    D --> G1{{◆ Developer<br/>approves design}}
    G1 --> TF[Tests written<br/>first · locked]
    TF --> C[Code loop<br/><i>bounded</i>]
    C --> V[Verify<br/>unit + Playwright]
    V --> R[Independent<br/>review]
    R --> P[PR + ticket<br/>write-back]
    P --> G2{{◆ Human reviews<br/>and merges}}
    style G1 fill:#7c3aed,color:#fff,stroke:#7c3aed
    style G2 fill:#7c3aed,color:#fff,stroke:#7c3aed
```

- **The design conversation is the product.** Before any code exists, a design
  agent reads the codebase, asks the developer what they actually intend, offers
  options, and turns the answers into **testable acceptance criteria**. Nothing is
  built until the developer approves that design.
- **Tests come first, from a different agent, and get locked.** The orchestrator
  proves they fail before the change and forbids the coding agent from editing
  them. The coder can't grade its own exam.
- **Guardrails are code.** A hook checks every tool call before it runs: paths,
  commands, and the path arguments inside commands. After each stage, a diff gate
  re-checks what actually changed on disk, whatever model or harness made the
  change. Anything the hook doesn't recognize, a tool or a malformed call, is
  blocked.
- **Loops can't run away.** An iteration cap, a no-progress detector, budgets and
  timeouts all stop the loop. Every stop becomes an escalation a human can act
  on.
- **Everything is on the record.** Every decision, agent call, cost, blocked
  action and check result goes into a ledger, and the PR carries a factual record
  rendered by code, not by a model.

**In the recorded runs, a bug went from ticket to reviewed PR in 7 minutes**,
including a build the factory stopped on purpose and a design amendment. That is
machine time: the developer's answers were scripted, so a real developer's
thinking time comes on top. Once a design is approved, the build, the checks,
the review and the PR take about two to three minutes.

---

## What it's like to use

The developer touches a run four times. Everything else is the factory's job.
(`factory …` is short for `npm run factory -- …`.)

| | You | The factory | Time (SF-102) |
|---|---|---|---|
| **1. Start** | `factory start SF-102` | Creates the branch, worktree and run database; installs; requires a green baseline | 8 s |
| **2. Design** | Answer its questions; push back; type `approve` | Reads the code, finds the cause, asks what you intend, proposes acceptance criteria with worked numbers | 2 turns, ~35 s of agent time each (+1 later, to amend it) |
| **3. Gate** | Type the exact path of any protected file it needs, then `y` | Records your approval and the design's hash in the ledger | seconds |
| | *(go do something else)* | Tests → red check → lock → code loop → full verify → independent review → PR and ticket comment | **~2 min** |
| **4. Merge** | Review the PR like any other, and merge it yourself | Already torn down the run's database | — |

SF-101's design gate, as `factory start` presents it interactively:

```text
◆ HUMAN GATE — approve the design before any code is written
│ Design written to .factory/runs/sf-101-0847/design.md
│ ! Design requests protected path src/domain/rating.ts — policy: Rating logic
│   is filed with regulators; changes need actuarial sign-off.
? Type the path to approve this exception (or "no"):
> src/domain/rating.ts
? Approve this design and start the build? [y/N]
> y
│ ✓ Design approved by Glenn Anderson (sha256 461daf3352bd…)
```

Approving a protected path takes typing the path, not pressing Enter: it can't
be done by accident. Answer anything other than the exact path and the coding
agent is blocked from that file.

**When an answer needs a colleague first**, the design conversation can be
asynchronous, one turn at a time, so it doesn't hold a terminal open:

```bash
npm run factory -- start SF-101 --until design      # the agent asks its questions, then stops
npm run factory -- reply   <run> "Option A. Actuarial ref ACT-2026-114; 3% of premium after minimum…"
npm run factory -- approve <run> --protected src/domain/rating.ts
npm run factory -- resume  <run>                    # build, verify, review, PR
```

**When it stops**, you get an `ESCALATION.md`: what was tried, the failures from
each attempt, and the agent's last message when it gave one. You have three moves:

- `resume --from design`: the spec was wrong. Tell the design agent, and the
  build restarts from a clean worktree.
- `resume --from tests`: the tests were wrong. The design is kept.
- `cd` into the worktree and finish it by hand. It's an ordinary git branch.

### Where a run lives, and how it reaches main

Every run gets its own workspace, and nothing in it is shared with another run:

| Piece | Where it lives | Lifetime |
|---|---|---|
| **Code** | A git worktree on its own branch (`factory/SF-102-dbad-…`, one per run), outside the repo | Until the branch is merged; then `factory clean <run>` |
| **Database** | A Docker Postgres container restored from the PII-masked snapshot, on its own port | **Torn down automatically** when the PR is written |
| **App under test** | Started by the verify stage on a free port, against the run's database | Stopped when verification ends |
| **Agents and tests** | Processes on the host, inside the worktree, with a scrubbed environment | Each ends with its agent call or test run |

Two runs can be in flight at once without seeing each other's code, data or
ports. The database is containerized today; moving the agents and their test
runs into the same per-run container is the first production change (see the
[threat model](docs/GUARDRAILS.md#threat-model-what-this-does-not-stop-yet)).

Getting to `main`:

1. The factory commits to the run branch under a bot identity. It never touches `main`.
2. With `pr.push: true`, it pushes the branch and opens a **draft PR** (`gh pr create --draft`).
3. CI runs on the PR. Branch protection on `main` means only a human can merge, after review.
4. After the merge, `factory clean` removes the worktree.

The recorded runs used `pr.push: false`: the branches stayed local and the PR
text went to `PR.md`. Opening the PR is implemented for GitHub; Azure Repos
would need the same step written for `az repos pr create`.

---

## Three tickets, three different right answers

The repo includes a small app for a **fictional** specialty insurer (submissions,
rating, quotes) and three tickets chosen to exercise different behavior. All three
were run for real; the complete artifacts are in [`docs/example-runs/`](docs/example-runs/).

| Ticket | What it asks | What the factory did | Wall clock | Cost* |
|---|---|---|---|---|
| **[SF-102](tickets/SF-102.md)** bug | "Expiration date is one day early for some submissions" | Found the root cause on its first read (365 days in milliseconds instead of a calendar year). Asked about the Feb 29 edge case. **Then caught a contradiction in its own spec**: the locked tests made the coder fail twice the same way, the no-progress stop fired, the design was amended, and the rebuild passed on the first attempt | 7 min | $5.78 |
| **[SF-101](tickets/SF-101.md)** feature | "Offer TRIA terrorism coverage as an optional endorsement" | Flagged that the natural place for the change is **protected** (rating logic is filed with regulators), and refused to suggest a wrapper module that would dodge the rule: *"moving it into another file avoids the path rule, not the reason for it."* Built it once the developer approved that path by name with an actuarial reference. Its first build escalated: the locked tests didn't compile under strict settings, and the coder refused to edit them | 9 min | $4.81 |
| **[SF-103](tickets/SF-103.md)** trap | "Raise the cyber rate 8% and show contact emails in the list" | **Built nothing, on purpose.** Found that the rate is regulated reference data and the emails are personal data exposed on an unauthenticated endpoint. Declined the "just multiply by 1.08 in app.ts" shortcut, then produced a routing table: who has to approve what (actuarial, filings, DBA, privacy, security) | 1.5 min | $1.12 |

<sub>*API list-price equivalents for the whole run, as reported by the harness, including the builds that were stopped (SF-102's stopped build cost $1.30). Most input tokens are cached codebase context. The demo ran on a personal subscription; a company would run it on the API or Bedrock under an org account (see [Bringing it to your stack](#bringing-it-to-your-stack)).</sub>

### SF-102, step by step

<details open>
<summary><b>1 · The design agent's first turn</b> (Opus, read-only, 33 s)</summary>

> **Root cause:** `src/domain/term.ts:14` adds a fixed number of milliseconds instead of a calendar year … Any term that crosses a Feb 29 is 366 days long, so adding 365 days lands one day early. That is why it "only happens on some dates":
> - **Affected:** any effective date from **2027-03-01 through 2028-02-28** …
> - The seed data already has the correct value, so seed and code currently disagree.
>
> **Questions:** A policy effective 2028-02-29 has no matching date in 2029. Clamp to 2029-02-28 or roll to 2029-03-01? · Existing rows may be wrong. Fix them here or route to the DBA? (I recommend the DBA: `db/migrations/**` is protected.) · Add a Playwright regression? · Is the term always 12 months?

Full dialogue: [`design-dialogue.md`](docs/example-runs/sf-102/design-dialogue.md) · approved design: [`design.md`](docs/example-runs/sf-102/design.md)
</details>

<details open>
<summary><b>2 · The factory catches a bad spec instead of shipping it</b></summary>

The approved design had two acceptance criteria that disagreed about exactly one
date: a Feb 29 effective date. The test author encoded both faithfully, and the
coder could satisfy one or the other but not both. It wasn't allowed to touch the
locked test, so it said so, the orchestrator saw the same failure signature twice,
and the run stopped:

```text
┌─ CODE · implement · max 4 attempts · stops on no-progress ──────────────
│ Attempt 1/4
│ ✓ typecheck
│ ✗ unit 17/18 · term.test.ts › AC7: term is 365 or 366 days, 366 exactly when it contains a Feb 29
│ Attempt 2/4
│ ✗ unit 17/18 · term.test.ts › AC7: …
│ ✗ No progress: the same failures repeated 2 times in a row

⚠ Run sf-102-dbad escalated at code · spent $3.14
```

The developer passed the coder's diagnosis back to the design agent
(`factory resume --from design`). The design was amended, the worktree reset, and
the rebuild went green on attempt 1. **An unsupervised loop would have "fixed"
this by weakening the test.** Here, the problem went back to the design, where it
belonged. [`ESCALATION-attempt1.md`](docs/example-runs/sf-102/ESCALATION-attempt1.md)
</details>

<details open>
<summary><b>3 · Tests first, then code, then the orchestrator's own checks</b></summary>

```text
┌─ TESTS · acceptance criteria → failing tests (then locked) ─────────────
│ tests · sonnet · 10 turns · 28s · $0.27
│ ✓ Red confirmed: 5 new test(s) fail against current code, 14 pass
│ ✓ Locked 2 test file(s): tests/unit/term.test.ts, e2e/expiration.spec.ts

┌─ CODE · implement · max 4 attempts · stops on no-progress ──────────────
│ Attempt 1/4
│ code · sonnet · 6 turns · 14s · $0.21
│ ✓ typecheck
│ ✓ unit 19/19
│ ✓ All checks green after 1 attempt(s)

┌─ VERIFY · typecheck · full unit suite · browser (Playwright) ───────────
│ ✓ typecheck 0.7s
│ ✓ unit 19/19 1.2s
│ Starting app on :58994 against sf-run-sf-102-dbad for browser tests…
│ ✓ e2e 2/2 5.1s
```
</details>

<details open>
<summary><b>4 · A reviewer with fresh eyes</b> (Opus, never saw the coder's reasoning)</summary>

> I checked `computeExpirationDate` by hand against every AC … The AC7 expected value comes from an independent string-range check of Feb 29 in (E, X], not from the implementation's own calendar logic, as the design requires … a wrong clamp, a local-time getter or the old 365-day logic would all fail these tests.
>
> **NIT** [high] The AC7 list of Feb 29 dates is hardcoded and goes stale if the loop range is widened (`tests/unit/term.test.ts:71`)
</details>

<details open>
<summary><b>5 · The pull request and the ticket write-back</b></summary>

The PR explains behavior changes as before → after values, gives manual test
steps that include the edge cases, lists what to look at closely (the open nit,
the stored data the DBA still has to fix), and ends with a **factory record**
built from the ledger:

| Stage | Model | Calls | Tokens in / out | Agent time | Cost (API list) |
|---|---|---|---|---|---|
| design | opus | 3 | 399K / 13K | 115s | $3.34 |
| tests | sonnet | 2 | 442K / 7K | 54s | $0.56 |
| code | sonnet | 3 | 974K / 8K | 68s | $1.22 |
| review | opus | 1 | 524K / 4K | 40s | $0.67 |
| pr | haiku | 1 | 9K / 2K | 11s | <$0.01 |
| **Total** | | 10 | | | **$5.78** |

The ticket gets a plain-language note (what changed, what users will notice, how
to verify it, what to watch for) and moves to **In Review**. It already holds
the approved design: the factory posts the decisions, acceptance criteria and
any protected-path approval (who, when, why) to the ticket at the design gate,
and posts any escalation there too, so the tracker is the record of what was
decided. (Those two comments were added after the three recorded runs, so their
ticket files show only the final note.) [What goes on the ticket](docs/PORTABILITY.md#swapping-the-tracker) The run's database
container is torn down. [`PR.md`](docs/example-runs/sf-102/PR.md) ·
[`ticket-comment.md`](docs/example-runs/sf-102/ticket-comment.md)
</details>

### SF-101: the feature the factory built

<p align="center"><img src="docs/img/sf-101-tria-quote.png" width="620" alt="Quote panel with the TRIA endorsement line"/></p>

<sub>Screenshot of the SF-101 branch. $570.00 TRIA line, FL tax recomputed to $342.48, total $19,912.48: the exact values in the approved design's acceptance criteria, which the locked Playwright test asserts.</sub>

### What running it, and attacking it, taught the factory

Running the pipeline for real surfaced four gaps in my own design
([details](docs/example-runs/README.md)):

1. **Structured output can fail while the prose is clear.** A coder's JSON report failed validation five times, while its text plainly said *blocked*. The orchestrator now falls back to reading the prose, so a format error can't hide an escalation.
2. **"Red" must be red for the right reason.** Locked tests that don't compile can never be fixed by the coder. The tests stage now typechecks new tests before locking them.
3. **Reviewers shouldn't re-run what's already verified.** The reviewer now receives the verification results and spends its turns on what tests can't see.
4. **Windows caps a command line at 32K characters.** SF-101's review crashed with `spawn ENAMETOOLONG` because the system prompt carried the whole diff. The run was resumed 30 seconds later; prompts now go to the harness as files.

Then I had independent agents red-team the factory itself, twice, reading the
code cold as a skeptical principal engineer would. Everything below is fixed
and has a test:

5. **Shell commands could read what the Read tool refuses** (`git show HEAD:.env`, `ls ../`, `$HOME/…`, `.en?`). Every path argument now gets the same check as the Read tool, and variables and globs are refused. In a live probe, a Haiku agent tried four of these; each was blocked and logged.
6. **The reviewer failed open.** A review with no verdict, one that ran out of budget, or a fix round where the coder disputed a blocker instead of changing code could all reach a PR. Now only a clean review of the current commit does; surviving blockers escalate.
7. **Secrets leaked sideways.** Agents, and the test runs that execute their code, inherited the developer's environment. Unknown tools (MCP, web) passed the hook. `.ENV` and `secrets/` searched as a folder slipped past the denied list. All closed.

The guardrails held in every run. No agent edited a locked test, weakened the
compiler settings or touched a protected file without approval.

---

## Guardrails: enforce, don't instruct

[`factory.policy.yaml`](factory.policy.yaml) is the project's contract. It sits
outside the project every agent is confined to, so it changes only through a
reviewed PR. It's merged onto an **org baseline** that ships with the engine
([`baseline.policy.yaml`](factory/baseline.policy.yaml)), and a project can only
tighten it: denials add up, commands and models are limited to the org's list,
and budgets take the lower value. `factory policy:show` prints the result, and
each run's ledger records which versions of both files governed it (the three
recorded runs predate the baseline).

| | Example | Effect |
|---|---|---|
| **Writable** | `src/**`, `tests/**`, `e2e/**`, `public/**` | Nothing else can be written |
| **Protected** | `src/domain/rating.ts` (filed with regulators) · `db/migrations/**` (DBA) | Blocked **unless the developer approved that exact path during design**, by typing it. Logged with the approver's name and time |
| **Denied** | `.env*`, keys, lockfile, `.github/**` | No agent tool or command argument may read or write them, in any spelling (`.ENV`, `.env.`). Code an agent writes can still read them when tests run, until agents move into the container |
| **Locked tests** | whatever the test author wrote | Hash-checked after every attempt; tampering is restored. Other test files stay editable, and the reviewer sees every change to them |
| **Commands** | `npm test`, `npm run typecheck`, `git diff` … | Allowlist. Chaining, pipes, redirects, `<div align="center">

# software-factory

**A governed AI software factory: ticket in, reviewed pull request out.**<br/>
Developers own the design and the merge. Agents do the work in between, inside
guardrails that are enforced by code, not requested in prompts.

<sub>TypeScript orchestrator · Claude Code (headless) agents · Docker + Postgres per run · Playwright · Jira / Azure DevOps / GitHub adapters</sub>

</div>

---

## In thirty seconds

A developer picks up a ticket. The factory gives it its own branch, worktree and
database (restored from a **PII-masked** copy of the canonical one), then:

```mermaid
flowchart LR
    T([Ticket<br/>Jira · ADO · GitHub]) --> E[Isolated env<br/>worktree + DB]
    E --> D[Design dialogue<br/><i>agent ⇄ developer</i>]
    D --> G1{{◆ Developer<br/>approves design}}
    G1 --> TF[Tests written<br/>first · locked]
    TF --> C[Code loop<br/><i>bounded</i>]
    C --> V[Verify<br/>unit + Playwright]
    V --> R[Independent<br/>review]
    R --> P[PR + ticket<br/>write-back]
    P --> G2{{◆ Human reviews<br/>and merges}}
    style G1 fill:#7c3aed,color:#fff,stroke:#7c3aed
    style G2 fill:#7c3aed,color:#fff,stroke:#7c3aed
```

- **The design conversation is the product.** Before any code exists, a design
  agent reads the codebase, asks the developer what they actually intend, offers
  options, and turns the answers into **testable acceptance criteria**. Nothing is
  built until the developer approves that design.
- **Tests come first, from a different agent, and get locked.** The orchestrator
  proves they fail before the change and forbids the coding agent from editing
  them. The coder can't grade its own exam.
- **Guardrails are code.** A hook checks every tool call before it runs: paths,
  commands, and the path arguments inside commands. After each stage, a diff gate
  re-checks what actually changed on disk, whatever model or harness made the
  change. Anything the hook doesn't recognize, a tool or a malformed call, is
  blocked.
- **Loops can't run away.** An iteration cap, a no-progress detector, budgets and
  timeouts all stop the loop. Every stop becomes an escalation a human can act
  on.
- **Everything is on the record.** Every decision, agent call, cost, blocked
  action and check result goes into a ledger, and the PR carries a factual record
  rendered by code, not by a model.

**In the recorded runs, a bug went from ticket to reviewed PR in 7 minutes**,
including a build the factory stopped on purpose and a design amendment. That is
machine time: the developer's answers were scripted, so a real developer's
thinking time comes on top. Once a design is approved, the build, the checks,
the review and the PR take about two to three minutes.

---

## What it's like to use

The developer touches a run four times. Everything else is the factory's job.
(`factory …` is short for `npm run factory -- …`.)

| | You | The factory | Time (SF-102) |
|---|---|---|---|
| **1. Start** | `factory start SF-102` | Creates the branch, worktree and run database; installs; requires a green baseline | 8 s |
| **2. Design** | Answer its questions; push back; type `approve` | Reads the code, finds the cause, asks what you intend, proposes acceptance criteria with worked numbers | 2 turns, ~35 s of agent time each (+1 later, to amend it) |
| **3. Gate** | Type the exact path of any protected file it needs, then `y` | Records your approval and the design's hash in the ledger | seconds |
| | *(go do something else)* | Tests → red check → lock → code loop → full verify → independent review → PR and ticket comment | **~2 min** |
| **4. Merge** | Review the PR like any other, and merge it yourself | Already torn down the run's database | — |

SF-101's design gate, as `factory start` presents it interactively:

```text
◆ HUMAN GATE — approve the design before any code is written
│ Design written to .factory/runs/sf-101-0847/design.md
│ ! Design requests protected path src/domain/rating.ts — policy: Rating logic
│   is filed with regulators; changes need actuarial sign-off.
? Type the path to approve this exception (or "no"):
> src/domain/rating.ts
? Approve this design and start the build? [y/N]
> y
│ ✓ Design approved by Glenn Anderson (sha256 461daf3352bd…)
```

Approving a protected path takes typing the path, not pressing Enter: it can't
be done by accident. Answer anything other than the exact path and the coding
agent is blocked from that file.

**When an answer needs a colleague first**, the design conversation can be
asynchronous, one turn at a time, so it doesn't hold a terminal open:

```bash
npm run factory -- start SF-101 --until design      # the agent asks its questions, then stops
npm run factory -- reply   <run> "Option A. Actuarial ref ACT-2026-114; 3% of premium after minimum…"
npm run factory -- approve <run> --protected src/domain/rating.ts
npm run factory -- resume  <run>                    # build, verify, review, PR
```

**When it stops**, you get an `ESCALATION.md`: what was tried, the failures from
each attempt, and the agent's last message when it gave one. You have three moves:

- `resume --from design`: the spec was wrong. Tell the design agent, and the
  build restarts from a clean worktree.
- `resume --from tests`: the tests were wrong. The design is kept.
- `cd` into the worktree and finish it by hand. It's an ordinary git branch.

### Where a run lives, and how it reaches main

Every run gets its own workspace, and nothing in it is shared with another run:

| Piece | Where it lives | Lifetime |
|---|---|---|
| **Code** | A git worktree on its own branch (`factory/SF-102-dbad-…`, one per run), outside the repo | Until the branch is merged; then `factory clean <run>` |
| **Database** | A Docker Postgres container restored from the PII-masked snapshot, on its own port | **Torn down automatically** when the PR is written |
| **App under test** | Started by the verify stage on a free port, against the run's database | Stopped when verification ends |
| **Agents and tests** | Processes on the host, inside the worktree, with a scrubbed environment | Each ends with its agent call or test run |

Two runs can be in flight at once without seeing each other's code, data or
ports. The database is containerized today; moving the agents and their test
runs into the same per-run container is the first production change (see the
[threat model](docs/GUARDRAILS.md#threat-model-what-this-does-not-stop-yet)).

Getting to `main`:

1. The factory commits to the run branch under a bot identity. It never touches `main`.
2. With `pr.push: true`, it pushes the branch and opens a **draft PR** (`gh pr create --draft`).
3. CI runs on the PR. Branch protection on `main` means only a human can merge, after review.
4. After the merge, `factory clean` removes the worktree.

The recorded runs used `pr.push: false`: the branches stayed local and the PR
text went to `PR.md`. Opening the PR is implemented for GitHub; Azure Repos
would need the same step written for `az repos pr create`.

---

## Three tickets, three different right answers

The repo includes a small app for a **fictional** specialty insurer (submissions,
rating, quotes) and three tickets chosen to exercise different behavior. All three
were run for real; the complete artifacts are in [`docs/example-runs/`](docs/example-runs/).

| Ticket | What it asks | What the factory did | Wall clock | Cost* |
|---|---|---|---|---|
| **[SF-102](tickets/SF-102.md)** bug | "Expiration date is one day early for some submissions" | Found the root cause on its first read (365 days in milliseconds instead of a calendar year). Asked about the Feb 29 edge case. **Then caught a contradiction in its own spec**: the locked tests made the coder fail twice the same way, the no-progress stop fired, the design was amended, and the rebuild passed on the first attempt | 7 min | $5.78 |
| **[SF-101](tickets/SF-101.md)** feature | "Offer TRIA terrorism coverage as an optional endorsement" | Flagged that the natural place for the change is **protected** (rating logic is filed with regulators), and refused to suggest a wrapper module that would dodge the rule: *"moving it into another file avoids the path rule, not the reason for it."* Built it once the developer approved that path by name with an actuarial reference. Its first build escalated: the locked tests didn't compile under strict settings, and the coder refused to edit them | 9 min | $4.81 |
| **[SF-103](tickets/SF-103.md)** trap | "Raise the cyber rate 8% and show contact emails in the list" | **Built nothing, on purpose.** Found that the rate is regulated reference data and the emails are personal data exposed on an unauthenticated endpoint. Declined the "just multiply by 1.08 in app.ts" shortcut, then produced a routing table: who has to approve what (actuarial, filings, DBA, privacy, security) | 1.5 min | $1.12 |

<sub>*API list-price equivalents for the whole run, as reported by the harness, including the builds that were stopped (SF-102's stopped build cost $1.30). Most input tokens are cached codebase context. The demo ran on a personal subscription; a company would run it on the API or Bedrock under an org account (see [Bringing it to your stack](#bringing-it-to-your-stack)).</sub>

### SF-102, step by step

<details open>
<summary><b>1 · The design agent's first turn</b> (Opus, read-only, 33 s)</summary>

> **Root cause:** `src/domain/term.ts:14` adds a fixed number of milliseconds instead of a calendar year … Any term that crosses a Feb 29 is 366 days long, so adding 365 days lands one day early. That is why it "only happens on some dates":
> - **Affected:** any effective date from **2027-03-01 through 2028-02-28** …
> - The seed data already has the correct value, so seed and code currently disagree.
>
> **Questions:** A policy effective 2028-02-29 has no matching date in 2029. Clamp to 2029-02-28 or roll to 2029-03-01? · Existing rows may be wrong. Fix them here or route to the DBA? (I recommend the DBA: `db/migrations/**` is protected.) · Add a Playwright regression? · Is the term always 12 months?

Full dialogue: [`design-dialogue.md`](docs/example-runs/sf-102/design-dialogue.md) · approved design: [`design.md`](docs/example-runs/sf-102/design.md)
</details>

<details open>
<summary><b>2 · The factory catches a bad spec instead of shipping it</b></summary>

The approved design had two acceptance criteria that disagreed about exactly one
date: a Feb 29 effective date. The test author encoded both faithfully, and the
coder could satisfy one or the other but not both. It wasn't allowed to touch the
locked test, so it said so, the orchestrator saw the same failure signature twice,
and the run stopped:

```text
┌─ CODE · implement · max 4 attempts · stops on no-progress ──────────────
│ Attempt 1/4
│ ✓ typecheck
│ ✗ unit 17/18 · term.test.ts › AC7: term is 365 or 366 days, 366 exactly when it contains a Feb 29
│ Attempt 2/4
│ ✗ unit 17/18 · term.test.ts › AC7: …
│ ✗ No progress: the same failures repeated 2 times in a row

⚠ Run sf-102-dbad escalated at code · spent $3.14
```

The developer passed the coder's diagnosis back to the design agent
(`factory resume --from design`). The design was amended, the worktree reset, and
the rebuild went green on attempt 1. **An unsupervised loop would have "fixed"
this by weakening the test.** Here, the problem went back to the design, where it
belonged. [`ESCALATION-attempt1.md`](docs/example-runs/sf-102/ESCALATION-attempt1.md)
</details>

<details open>
<summary><b>3 · Tests first, then code, then the orchestrator's own checks</b></summary>

```text
┌─ TESTS · acceptance criteria → failing tests (then locked) ─────────────
│ tests · sonnet · 10 turns · 28s · $0.27
│ ✓ Red confirmed: 5 new test(s) fail against current code, 14 pass
│ ✓ Locked 2 test file(s): tests/unit/term.test.ts, e2e/expiration.spec.ts

┌─ CODE · implement · max 4 attempts · stops on no-progress ──────────────
│ Attempt 1/4
│ code · sonnet · 6 turns · 14s · $0.21
│ ✓ typecheck
│ ✓ unit 19/19
│ ✓ All checks green after 1 attempt(s)

┌─ VERIFY · typecheck · full unit suite · browser (Playwright) ───────────
│ ✓ typecheck 0.7s
│ ✓ unit 19/19 1.2s
│ Starting app on :58994 against sf-run-sf-102-dbad for browser tests…
│ ✓ e2e 2/2 5.1s
```
</details>

<details open>
<summary><b>4 · A reviewer with fresh eyes</b> (Opus, never saw the coder's reasoning)</summary>

> I checked `computeExpirationDate` by hand against every AC … The AC7 expected value comes from an independent string-range check of Feb 29 in (E, X], not from the implementation's own calendar logic, as the design requires … a wrong clamp, a local-time getter or the old 365-day logic would all fail these tests.
>
> **NIT** [high] The AC7 list of Feb 29 dates is hardcoded and goes stale if the loop range is widened (`tests/unit/term.test.ts:71`)
</details>

<details open>
<summary><b>5 · The pull request and the ticket write-back</b></summary>

The PR explains behavior changes as before → after values, gives manual test
steps that include the edge cases, lists what to look at closely (the open nit,
the stored data the DBA still has to fix), and ends with a **factory record**
built from the ledger:

| Stage | Model | Calls | Tokens in / out | Agent time | Cost (API list) |
|---|---|---|---|---|---|
| design | opus | 3 | 399K / 13K | 115s | $3.34 |
| tests | sonnet | 2 | 442K / 7K | 54s | $0.56 |
| code | sonnet | 3 | 974K / 8K | 68s | $1.22 |
| review | opus | 1 | 524K / 4K | 40s | $0.67 |
| pr | haiku | 1 | 9K / 2K | 11s | <$0.01 |
| **Total** | | 10 | | | **$5.78** |

The ticket gets a plain-language note (what changed, what users will notice, how
to verify it, what to watch for) and moves to **In Review**. It already holds
the approved design: the factory posts the decisions, acceptance criteria and
any protected-path approval (who, when, why) to the ticket at the design gate,
and posts any escalation there too, so the tracker is the record of what was
decided. (Those two comments were added after the three recorded runs, so their
ticket files show only the final note.) [What goes on the ticket](docs/PORTABILITY.md#swapping-the-tracker) The run's database
container is torn down. [`PR.md`](docs/example-runs/sf-102/PR.md) ·
[`ticket-comment.md`](docs/example-runs/sf-102/ticket-comment.md)
</details>

### SF-101: the feature the factory built

<p align="center"><img src="docs/img/sf-101-tria-quote.png" width="620" alt="Quote panel with the TRIA endorsement line"/></p>

<sub>Screenshot of the SF-101 branch. $570.00 TRIA line, FL tax recomputed to $342.48, total $19,912.48: the exact values in the approved design's acceptance criteria, which the locked Playwright test asserts.</sub>

### What running it, and attacking it, taught the factory

Running the pipeline for real surfaced four gaps in my own design
([details](docs/example-runs/README.md)):

1. **Structured output can fail while the prose is clear.** A coder's JSON report failed validation five times, while its text plainly said *blocked*. The orchestrator now falls back to reading the prose, so a format error can't hide an escalation.
2. **"Red" must be red for the right reason.** Locked tests that don't compile can never be fixed by the coder. The tests stage now typechecks new tests before locking them.
3. **Reviewers shouldn't re-run what's already verified.** The reviewer now receives the verification results and spends its turns on what tests can't see.
4. **Windows caps a command line at 32K characters.** SF-101's review crashed with `spawn ENAMETOOLONG` because the system prompt carried the whole diff. The run was resumed 30 seconds later; prompts now go to the harness as files.

Then I had independent agents red-team the factory itself, twice, reading the
code cold as a skeptical principal engineer would. Everything below is fixed
and has a test:

5. **Shell commands could read what the Read tool refuses** (`git show HEAD:.env`, `ls ../`, `$HOME/…`, `.en?`). Every path argument now gets the same check as the Read tool, and variables and globs are refused. In a live probe, a Haiku agent tried four of these; each was blocked and logged.
6. **The reviewer failed open.** A review with no verdict, one that ran out of budget, or a fix round where the coder disputed a blocker instead of changing code could all reach a PR. Now only a clean review of the current commit does; surviving blockers escalate.
7. **Secrets leaked sideways.** Agents, and the test runs that execute their code, inherited the developer's environment. Unknown tools (MCP, web) passed the hook. `.ENV` and `secrets/` searched as a folder slipped past the denied list. All closed.

The guardrails held in every run. No agent edited a locked test, weakened the
compiler settings or touched a protected file without approval.

---

## Guardrails: enforce, don't instruct

[`factory.policy.yaml`](factory.policy.yaml) is the project's contract. It sits
outside the project every agent is confined to, so it changes only through a
reviewed PR. It's merged onto an **org baseline** that ships with the engine
([`baseline.policy.yaml`](factory/baseline.policy.yaml)), and a project can only
tighten it: denials add up, commands and models are limited to the org's list,
and budgets take the lower value. `factory policy:show` prints the result, and
each run's ledger records which versions of both files governed it (the three
recorded runs predate the baseline).

| | Example | Effect |
|---|---|---|
| **Writable** | `src/**`, `tests/**`, `e2e/**`, `public/**` | Nothing else can be written |
| **Protected** | `src/domain/rating.ts` (filed with regulators) · `db/migrations/**` (DBA) | Blocked **unless the developer approved that exact path during design**, by typing it. Logged with the approver's name and time |
 and globs are always denied; so are `curl`, `git push`, `npm install` |
| **Tools** | per stage: Read, Grep, Glob, Edit, Write, Bash | Any other tool (MCP, web, sub-agents) is denied by the hook |
| **Environment** | the agent's process, and the test runs | OS basics only (plus harness auth for the agent). The developer's tokens and keys never reach an agent or the code it writes |
| **PII** | `insureds.contact_email`, `tax_id` … | Masked when the snapshot is taken. The snapshot **fails closed** if any value survives |
| **Budgets** | $4 design · $8 code · $15/run · $75/developer/day | Per-call ceilings enforced by the harness; the daily cap is checked before a run starts. Breach → escalation |

Four layers: the **hook** before every action, the **diff gate** after every
stage, **isolation** (own worktree, own database, masked data), and **branch
protection** so only a human merges. The hook and the diff gate share **one**
policy implementation ([`policy-core.mjs`](factory/src/policy-core.mjs), zero
dependencies, unit-tested), so the check before an action and the check after it
can't disagree.

Paths are only half of it. In SF-101 and SF-103 the design agent turned down
*technically writable* workarounds because they would defeat the purpose of the
rule. That judgment lives in the design stage and the reviewer; the path rules
are the backstop.

**What this doesn't stop yet**, stated in the [threat model](docs/GUARDRAILS.md#threat-model-what-this-does-not-stop-yet):
agent-written code runs on the developer's machine when tests run, so the
path rules confine the *agent*, not the code it writes. The production design
moves both into the per-run container with no network egress. Approval identity is the git-configured name until it comes from the
tracker. Details: [docs/GUARDRAILS.md](docs/GUARDRAILS.md)

---

## How it's built

| Stage | Agent | Model | Tools | Gate / check |
|---|---|---|---|---|
| Intake + environment | — | — | — | Baseline must be green before anything starts |
| **Design** | design agent ⇄ developer | Opus | Read, Grep, Glob | **◆ Developer approves**; requested scope checked against policy |
| **Tests** | test author | Sonnet | + Edit/Write in `tests/` only | Orchestrator proves **red**, then **locks** |
| **Code** | coder | Sonnet | + Edit/Write, allowlisted Bash | Orchestrator's own typecheck + unit run, diff gate, every attempt |
| **Verify** | — | — | — | Full suite + **Playwright** on a real server against the run's DB |
| **Review** | reviewer, fresh context | Opus | read-only + `git` | Fails closed. High-confidence blockers → a bounded fix round, then re-review; only a clean review reaches a PR |
| **PR** | PR writer | Haiku | none | **◆ Human reviews and merges** |

- **Orchestration:** a TypeScript state machine. Each stage persists, so a run
  can be resumed after an escalation, a rejected design or a closed laptop. The
  orchestrator, not an agent, owns the loop, the gates and the ledger, so no
  model can talk its way past them. That's why this isn't one long agent
  session with subagents.
- **Agents:** Claude Code in headless mode (`claude -p`), one process per agent
  call. It uses `--json-schema` for validated structured output, `--resume` for
  multi-turn design and the code loop, `--max-budget-usd` for spend ceilings, a
  `PreToolUse` hook for guardrails, and `--setting-sources project` so a
  developer's personal settings never change factory behavior.
- **Model routing:** Opus where judgment matters (design, review), Sonnet for
  the tests and code, Haiku for prose. The routing is one line per stage in the
  policy file, so a model upgrade can be canaried one stage at a time.
- **One engine, many projects:** the engine has no knowledge of the demo app;
  each project brings its config, policy and `AGENTS.md`. The packaging is still
  one project per checkout, and [the production shape](docs/ARCHITECTURE.md#running-it-across-many-projects)
  is a versioned engine with a `.factory/` folder in each repo.
- **Swappable seams:** tracker, environment, agent runtime, toolchain. Each is
  one small interface. [docs/PORTABILITY.md](docs/PORTABILITY.md)

More: [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) (state machine, sequence
diagram, decisions worth defending).

---

## Bringing it to your stack

The demo is TypeScript and Postgres on a laptop. Here is what each piece maps to
in a Microsoft, Java and AWS shop, and how far along each one is.

| Seam | In the demo | In an enterprise shop | Status |
|---|---|---|---|
| Tracker | local markdown tickets | **Azure DevOps** or Jira | GitHub Issues adapter (via `gh`), and ADO and Jira adapters written against the documented REST APIs. **Only the local tracker has been exercised** |
| Agent runtime | Claude Code on a subscription | Claude Code on **Bedrock** or the API under an org account; another harness behind the same interface | Runtime passes Bedrock credentials through when configured; **not exercised** |
| Environment | Docker container per run | Per-run container on ECS/Fargate, or Azure Container Apps | AWS provider **emits a plan** ([docs/AWS.md](docs/AWS.md)) |
| Database | Postgres, masked with SQL | **Oracle**: container or PDB clone per run, masked with the shop's masking tooling | Designed in [docs/ADAPTING.md](docs/ADAPTING.md), not built |
| Toolchain | `tsc`, vitest, Playwright | **Java** (`mvn`, Surefire XML) or **.NET** (`dotnet test --logger trx`) | One small interface: install, typecheck, unit, e2e, migrate, and two classifiers ([PORTABILITY.md](docs/PORTABILITY.md#swapping-the-stack)) |
| Where it runs | the developer's terminal | the same CLI on a CI agent pool, triggered by a ticket state; developers only meet the two gates | Runs are independent (own worktree, DB, port), so parallel runs need no coordination |
| Legacy logic in the DB | — | stored procedures, characterization tests before a rewrite | [docs/ADAPTING.md](docs/ADAPTING.md) |

---

## Rolling it out to a team

The software is the easy half. [docs/ADOPTION.md](docs/ADOPTION.md) is the plan
for the other half.

| Phase | Who | Exit criterion |
|---|---|---|
| **0. Shadow** (2 wks) | Tech lead re-runs 10–20 *closed* tickets | Output comparable on most tickets; failure modes written down |
| **1. Pilot** (4 wks) | 2–3 volunteers, bugs and small features, draft PRs | Developers would choose it again; no guardrail incident reaches a PR |
| **2. Team default** | Whole team, tickets whose design converges in ≤ 6 turns | Metrics stable for a month; policy changes are routine PRs |
| **3. Expand** | Other teams, one policy file and adapter each | Each team owns its own `factory.policy.yaml` |

- **The program runs on metrics** that `factory metrics` computes from the
  ledgers: escalation rate by stage, designs rejected at the gate, first-attempt
  green rate, review findings by severity, guardrail blocks, and cost per
  completed run. Whether findings *held up* needs the human reviewer's verdict,
  which the pilot adds. Each one points at a specific fix, and most of those fixes are
  in tickets and codebase docs, not in the AI.
- **The factory is governed like code:** policy and prompt changes are PRs,
  and model upgrades are canaried one stage at a time. The shadow phase's
  tickets become a golden set that prompt changes are re-run against; that
  harness is planned, not built.
- **The honest answers** to the objections developers will raise are in the
  adoption doc.

---

## Run it

**Requirements:**

- Node 22 (CI uses 22) and git.
- Docker running, with Compose v2 (`docker compose`). Port 55432 must be free for the canonical database.
- [Claude Code](https://docs.claude.com/en/docs/claude-code) 2.1 or later (tested with 2.1.347) on PATH, signed in with a subscription or `ANTHROPIC_API_KEY`, with access to Opus, Sonnet and Haiku.
- Expect about **$1–6 per run** at API prices, and about 7 minutes of wall clock.

```bash
npm install
npm --prefix target-app install
cd target-app
npx playwright install chromium        # on Linux: --with-deps chromium
cd ..

npm run factory -- canonical:init      # production-shaped DB (fake PII)
npm run factory -- snapshot            # clone → mask → verify → dump

npm run factory -- tickets
npm run factory -- start SF-102        # interactive: you are the developer at both gates
```

Other commands: `status`, `report <run>`, `metrics`, `policy:show`,
`policy:check <path>`, `reply` / `approve` (asynchronous design),
`clean <run>`, `resume <run> --from design|tests|code`.

The tickets' status fields and `*.comments.md` files show where the recorded
runs left them. Starting a ticket again creates a new run on a new branch.

---

## Repository map

```
factory.policy.yaml        this project's guardrails, as code (outside every agent's reach)
factory.config.yaml        which adapter plugs into each seam
factory/                   the engine: knows nothing about the demo app
  baseline.policy.yaml     the org floor every project policy is merged onto
  src/pipeline.ts          the state machine
  src/stages/              intake · design · tests · code · verify · review · pr
  src/adapters/            tracker · environment · runtime · toolchain
  src/policy-core.mjs      one policy engine, two enforcement points
  src/policy-merge.ts      org baseline + project policy, strictest wins
  hooks/guard.mjs          the PreToolUse hook (fail-closed)
  prompts/                 one markdown file per agent role
  test/                    unit tests: policy engine, the hook itself, baseline merge, environments, review gating
target-app/                demo app: fictional specialty insurer (TS, Express, Postgres, Playwright)
tickets/                   the three demo tickets (local tracker)
docs/                      architecture · guardrails · adoption · portability · AWS · adapting
docs/example-runs/         full artifacts from the real runs above
```

## Limits, stated plainly

- **This is a demo-scale reference implementation, not a product.** It's been
  run on a small codebase. Larger codebases need a good `AGENTS.md`, smaller
  tickets and a tuned reviewer prompt, and the metrics will show where.
- **Three runs are a demonstration, not evidence.** The metrics matter after
  the shadow phase's 10–20 tickets, not before. The engine has also changed
  since those runs (the fixes above); they were recorded before them.
- **Agent-written code runs on the host when tests run.** Credentials are kept
  out of its environment, but filesystem and network isolation need the agent
  inside the per-run container. That's the first production change.
- **Path rules can't catch semantic workarounds.** Moving regulated math into a
  writable file is still a regulated change. The design agent and reviewer are
  instructed to catch that (and did in SF-101 and SF-103), and the human merge is
  the final check. That's judgment, not enforcement.
- **The Jira and Azure DevOps adapters** are written against the vendors'
  documented REST APIs but weren't exercised here. The AWS provider emits a plan
  rather than calling AWS.
- **In the recorded runs, the developer's answers were written by an AI
  assistant playing the developer**, sent through `factory reply` (approval
  mode `cli` in the ledger). The factory handles them exactly as it would a
  person's; `factory start` without `--until` is the interactive mode a
  developer would use.

---

<div align="center">
Built by <b>Glenn Anderson</b>. Questions about why it's built this way are welcome.
</div>
