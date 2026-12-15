# Adapting it to a real codebase

The demo target is deliberately small. This is what changes when the target is
a large, older, database-centric system, for example an Oracle-backed Java or
.NET application being modernized.

## 1. Oracle as the environment database

`EnvironmentProvider` doesn't care which database it is. For Oracle:

- **Locally:** the `gvenzl/oracle-free` container image starts in under a
  minute. `snapshot()` becomes Data Pump (`expdp`) from a sanitized schema, or a
  PDB clone (`CREATE PLUGGABLE DATABASE … FROM …`), which is Oracle's own fast
  clone. `provision()` becomes `impdp` into a fresh container, or a PDB plug-in.
- **Sanitization:** the same `data.pii` list in policy. The masking SQL is
  Oracle dialect, and the same fail-closed verification query runs before
  anything is exported. Oracle Data Masking and Subsetting does this
  commercially if the organization already licenses it.
- **Shared environments:** if a full database per run is too heavy, provision
  one PDB per run inside a shared container database. Isolation is still per run.

## 2. Legacy logic that lives in the database

In older systems much of the behavior is in triggers, stored procedures and
views, so a "code change" is often a database change. Three adjustments:

- **Make the DDL visible to the design agent.** Export procedures, triggers and
  views to files in the repo (most teams already keep these under source
  control). The design agent reads them like any other code. Without them it
  is designing blind.
- **Protect them by default.** Put `db/**` under `paths.protected`. The design
  conversation then has to say explicitly "this change needs a trigger change",
  and the developer approves it by name. That is exactly the conversation a team
  wants to have about a trigger.
- **Test them in the run's database.** Run the migrate step (Flyway/Liquibase)
  against the per-run database in the verify stage, and give the toolchain an
  integration-test command that exercises procedures through the application.

## 3. A rewrite rather than a change

When the goal is to rebuild a legacy system:

- **Characterization tests come first.** Use the same tests stage: point it at
  the *legacy* behavior, let it write tests that pin today's outputs for
  representative inputs, and lock them. The new implementation must then pass
  the same locked tests. "Tests written first and locked" is how you prove the
  rewrite didn't change behavior nobody documented.
- **Make the design agent's job reading old code.** Add the legacy source as a
  read-only reference (simplest: a read-only folder inside the target project,
  e.g. `legacy/**`, left out of `paths.writable`, so agents can read it and the
  policy blocks writes. The guard confines agents to one project root today, so
  a separate directory via Claude Code's `--add-dir` would need a small guard
  change to allow reads there). The design conversation then becomes "here is what the old
  code does, including the edge cases; confirm which ones we keep."
- **Size the tickets.** The factory works best on changes a reviewer can read in
  one sitting. Break a rewrite into slices (one endpoint, one procedure, one
  report) and let each slice go through the gates.

## 4. Codebase guidance

The single largest quality lever on a real codebase is a good `AGENTS.md`:
architecture in one page, where things live, the conventions a new hire gets
told on day one, and the traps. Every agent reads it. Treat it as a living
document, and add to it whenever the review stage or a human catches the same
mistake twice.

## 5. Scaling past one machine

- Runs are independent: separate worktree, database and branch. Concurrency is
  limited by model-API rate limits and the per-developer budget, not by the
  design.
- Run the orchestrator in CI or in containers (see [AWS.md](AWS.md)) so
  developers only handle the two human gates: design approval (CLI, or a ticket
  comment via `factory reply`) and PR review (the Git host).
