import { join } from "node:path";
import { BudgetExceeded, callAgent, prompt, type Ctx } from "../context.js";
import type { Run } from "../run.js";
import { testsSchema } from "../schemas.js";
import { diffGate, policyBrief, sha256File, writeGuardConfig } from "../policy.js";
import { commitAll, head } from "../git.js";
import { renderDesign } from "./design.js";
import { banner, c, fail, info, ok, warn } from "../util/term.js";

/**
 * Stage 3: tests first. A separate agent turns acceptance criteria into
 * failing tests BEFORE implementation exists, then the orchestrator proves
 * they fail and locks them. The coding agent cannot weaken its own exam.
 */
export async function writeTests(ctx: Ctx, run: Run): Promise<boolean> {
  const s = run.state;
  const d = s.design!.doc!;
  banner("tests", "acceptance criteria → failing tests (then locked)");
  run.log("tests", "stage_start", { criteria: d.acceptanceCriteria.length });
  const guard = writeGuardConfig(run, ctx.policy, "tests");
  const since = await head(s.worktree);
  const system = prompt(ctx, "test-author", {
    DESIGN: renderDesign(s.ticket.id, d),
    POLICY: policyBrief(ctx.policy, s.design!.approval!.approvedProtected),
  });

  let ask = `Write the failing tests for ticket ${s.ticket.id} now.`;
  let sessionId: string | undefined;
  for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt++) {
    let res;
    try {
      res = await callAgent(ctx, run, "tests", {
        role: "tests",
        systemPrompt: system,
        prompt: ask,
        tools: ["Read", "Grep", "Glob", "Edit", "Write", "Bash"],
        allowedCommands: ctx.policy.commands.allowed,
        guardConfigPath: guard.path,
        jsonSchema: testsSchema,
        resumeSessionId: sessionId,
      });
    } catch (e) {
      if (e instanceof BudgetExceeded) return escalate(run, e.message);
      throw e;
    }
    sessionId = res.sessionId;
    if (!res.ok) return escalate(run, `Test author failed: ${res.error}`);

    const gateRes = await diffGate(run, ctx.cfg, guard.cfg, since);
    if (gateRes.violations.length) {
      warn(`Diff gate reverted ${gateRes.violations.length} out-of-policy change(s): ${gateRes.violations.map((v) => v.path).join(", ")}`);
    }
    const testFiles = gateRes.changed.filter((p) => ctx.toolchain.isTestFile(p) && !gateRes.violations.some((v) => v.path.endsWith(p)));
    if (!testFiles.length) return escalate(run, "Test author produced no test files.");
    for (const t of (res.structured?.tests ?? []) as { file: string; name: string; criterion: string }[]) {
      info(c.gray(`${t.criterion.padEnd(5)} ${t.name}`));
    }

    // Prove red: new unit tests must fail; pre-existing tests must still pass.
    const unit = await ctx.toolchain.unit(s.projectRoot, run.path("unit-red.json"));
    const unitTestFiles = testFiles.filter((f) => !f.startsWith("e2e/"));
    const newFailures = unit.failures.filter((f) => unitTestFiles.some((t) => f.startsWith(t)));
    const oldFailures = unit.failures.filter((f) => !unitTestFiles.some((t) => f.startsWith(t)));
    run.log("tests", "check", { name: "red", ok: !unit.ok, newFailures, oldFailures, counts: unit.counts });

    if (oldFailures.length) {
      warn(`Pre-existing tests now fail: ${oldFailures.join("; ")}`);
    }

    // Red for the RIGHT reason: once locked, the coder can't fix a test that doesn't
    // compile. Errors that only say "this doesn't exist yet" (the design's new
    // exports/fields) are expected; anything else in a test file is the test's fault.
    const tc = await ctx.toolchain.typecheck(s.projectRoot);
    const testCompileErrors = tc.failures.filter(
      (f) => testFiles.some((t) => f.startsWith(t + " ")) && !ctx.toolchain.isPendingImplementation(f),
    );
    run.log("tests", "check", { name: "tests-compile", ok: testCompileErrors.length === 0, errors: testCompileErrors });
    if (testCompileErrors.length) {
      warn(`New tests have compile errors unrelated to the pending implementation: ${testCompileErrors.join("; ")}`);
      if (attempt === MAX_ATTEMPTS) break;
      ask =
        "Your tests have type errors that no implementation could fix, and once locked nobody can fix them. " +
        "The project compiles with strict settings (including noUncheckedIndexedAccess). Fix these, then run `npm run typecheck`:\n" +
        tc.output;
      continue;
    }

    const onlyE2E = unitTestFiles.length === 0;
    if (newFailures.length || onlyE2E) {
      if (onlyE2E) warn("All new tests are browser tests; red is confirmed in the verify stage instead.");
      else ok(`Red confirmed: ${newFailures.length} new test(s) fail against current code, ${unit.counts?.passed ?? 0} pass`);
      const locked: Record<string, string> = {};
      for (const f of testFiles) locked[f] = sha256File(join(s.projectRoot, f));
      s.tests = { lockedFiles: locked, redConfirmed: !onlyE2E };
      s.tests.commit = await commitAll(s.worktree, `test(${s.ticket.id}): failing tests for acceptance criteria [locked]\n\nWritten by the test-author agent from the approved design before any implementation.`);
      run.save();
      ok(`Locked ${testFiles.length} test file(s): ${testFiles.map((f) => c.bold(f)).join(", ")}`);
      run.log("tests", "stage_end", { locked: Object.keys(locked), commit: s.tests.commit });
      run.setStatus("code");
      return true;
    }
    warn("The new tests PASS against the current code, so they do not detect the missing behavior.");
    ask =
      "Your tests pass against the current, unchanged implementation, so they cannot detect the change the design asks for. " +
      "Rewrite them so each acceptance criterion fails today for the right reason.";
  }
  return escalate(run, "Could not produce tests that compile and fail before the change (the criteria may already be met, or be untestable as written).");
}

const MAX_ATTEMPTS = 3;

function escalate(run: Run, reason: string): false {
  fail(reason);
  run.escalate("tests", reason, "");
  return false;
}
