import { BudgetExceeded, callAgent, prompt, type Ctx } from "../context.js";
import type { Run } from "../run.js";
import { coderSchema } from "../schemas.js";
import { diffGate, policyBrief, sha256, writeGuardConfig } from "../policy.js";
import { commitAll, head, restorePaths } from "../git.js";
import { renderDesign } from "./design.js";
import type { CheckResult } from "../adapters/toolchain/types.js";
import { banner, c, fail, info, ok, warn } from "../util/term.js";

/**
 * Stage 4: the bounded implementation loop.
 *
 *   agent attempt → diff gate → orchestrator runs typecheck + unit tests
 *        ▲                                         │ fail
 *        └──── failures fed back (same session) ◄──┘
 *
 * Stops on: success · iteration cap · same failure signature N times in a row
 * (no progress) · stage/run budget · wall-clock timeout · agent reports blocked.
 * Every stop that isn't success becomes an escalation a human can act on.
 */
export async function codeLoop(ctx: Ctx, run: Run, feedback?: string, label = "implement"): Promise<boolean> {
  const s = run.state;
  const L = ctx.policy.loop;
  banner("code", `${label} · max ${L.maxCodeIterations} attempts · stops on no-progress`);
  run.log("code", "stage_start", { label });
  const guard = writeGuardConfig(run, ctx.policy, "code");
  const stageStart = await head(s.worktree);
  const system = prompt(ctx, "coder", {
    DESIGN: renderDesign(s.ticket.id, s.design!.doc!),
    POLICY: policyBrief(ctx.policy, s.design!.approval!.approvedProtected),
    LOCKED_TESTS: Object.keys(s.tests?.lockedFiles ?? {}).map((f) => `- ${f}`).join("\n") || "(none)",
  });
  s.code ??= { iterations: 0 };
  s.code.concerns = undefined; // only this round's rebuttals reach the next review
  // A follow-up round (verify or review feedback) gets two more attempts on top of what was used.
  // A resumed run (after an escalation) gets a fresh full allowance; the run budget still caps spend.
  const cap = s.code.iterations + (feedback ? 2 : L.maxCodeIterations);

  let message = feedback ?? `Implement the approved design for ${s.ticket.id}.`;
  let lastSig = "";
  let repeats = 0;
  let lastAgentText = "";
  const history: { attempt: number; failures: string[] }[] = [];

  for (;;) {
    if (s.code.iterations >= cap) {
      return stop(run, "Iteration cap reached", history);
    }
    s.code.iterations++;
    run.save();
    info(`${c.bold(`Attempt ${s.code.iterations}/${cap}`)}`);

    let res;
    try {
      res = await callAgent(ctx, run, "code", {
        role: "code",
        systemPrompt: system,
        prompt: message,
        tools: ["Read", "Grep", "Glob", "Edit", "Write", "Bash"],
        allowedCommands: ctx.policy.commands.allowed,
        guardConfigPath: guard.path,
        jsonSchema: coderSchema,
        resumeSessionId: s.code.sessionId,
      });
    } catch (e) {
      if (e instanceof BudgetExceeded) return stop(run, e.message, history);
      throw e;
    }
    s.code.sessionId = res.sessionId ?? s.code.sessionId;
    run.save();
    if (res.stopReason === "timeout") return stop(run, "Agent exceeded the stage wall-clock limit", history);

    // Structured output is preferred, but a model can fail to produce valid JSON
    // while its prose is perfectly clear. Never lose a "blocked" signal to a format error.
    const out =
      (res.structured as { status: string; summary: string; concerns?: string[]; blockedReason?: string } | undefined) ??
      fromText(res.text);
    if (!res.structured) run.log("code", "info", { structuredOutput: "missing", fallback: out?.status ?? "none" });
    if (out?.status === "blocked") {
      fail(`Agent stopped: ${(out.blockedReason ?? out.summary).split("\n")[0]}`);
      run.escalate(
        "code",
        "Coding agent reported it is blocked",
        `${out.blockedReason ?? out.summary}\n\nIf the agent is right that the design or a locked test is wrong, amend the design:\n` +
          `npm run factory -- resume ${s.id} --from design`,
      );
      return false;
    }
    lastAgentText = res.text;
    if (out?.concerns?.length) {
      for (const cn of out.concerns) warn(`Agent concern: ${cn}`);
      s.code.concerns = out.concerns;
      run.log("code", "info", { concerns: out.concerns });
    }

    // Layer 2: what actually changed on disk, regardless of what the agent says.
    const gateRes = await diffGate(run, ctx.cfg, guard.cfg, stageStart);
    const problems: string[] = [];
    for (const v of gateRes.violations) problems.push(`policy: ${v.path} — ${v.decision.reason} (change reverted)`);
    if (gateRes.tamperedLocks.length) {
      await restorePaths(s.worktree, stageStart, gateRes.tamperedLocks.map((p) => `${ctx.cfg.target.subdir}/${p}`));
      problems.push(...gateRes.tamperedLocks.map((p) => `locked test modified: ${p} (restored)`));
    }
    if (gateRes.outsideDesign.length) warn(`Changed outside the design's file list: ${gateRes.outsideDesign.join(", ")}`);

    const tc = await ctx.toolchain.typecheck(s.projectRoot);
    const ut = await ctx.toolchain.unit(s.projectRoot, run.path(`unit-attempt-${s.code.iterations}.json`));
    report(tc);
    report(ut);
    run.log("code", "loop", {
      attempt: s.code.iterations,
      typecheck: tc.ok,
      unit: ut.ok,
      failures: [...tc.failures, ...ut.failures],
      policyProblems: problems,
    });

    if (tc.ok && ut.ok && problems.length === 0) {
      s.code.commit = await commitAll(
        s.worktree,
        feedback
          ? `fix(${s.ticket.id}): ${label}\n\n${out?.summary ?? ""}`
          : `${s.ticket.type === "bug" ? "fix" : "feat"}(${s.ticket.id}): ${s.ticket.title.slice(0, 60)}\n\n${out?.summary ?? ""}\n\nImplemented by the coding agent against the approved design; locked tests pass.`,
      );
      run.save();
      ok(`All checks green after ${s.code.iterations} attempt(s)`);
      run.log("code", "stage_end", { iterations: s.code.iterations, commit: s.code.commit });
      run.setStatus("verify");
      return true;
    }

    const failures = [...problems, ...tc.failures, ...ut.failures];
    history.push({ attempt: s.code.iterations, failures });
    const sig = sha256(failures.slice().sort().join("\n"));
    repeats = sig === lastSig ? repeats + 1 : 1;
    lastSig = sig;
    if (repeats >= L.noProgressRepeats) {
      return stop(run, `No progress: the same failures repeated ${repeats} times in a row`, history, lastAgentText);
    }
    message = [
      `The orchestrator re-ran the checks after attempt ${s.code.iterations}. They did not pass.`,
      problems.length ? `\nPolicy problems:\n${problems.map((p) => `- ${p}`).join("\n")}` : "",
      !tc.ok ? `\nTypecheck failures:\n${tc.output}` : "",
      !ut.ok ? `\nUnit test failures:\n${ut.failures.map((f) => `- ${f}`).join("\n")}\n\nOutput:\n${ut.output}` : "",
      `\nDiagnose the root cause before changing code. If you are making the same change again, stop and reconsider.`,
    ].join("\n");
  }
}

function report(r: CheckResult): void {
  const counts = r.counts ? ` ${r.counts.passed}/${r.counts.total}` : "";
  if (r.ok) ok(`${r.name}${counts}`);
  else fail(`${r.name}${counts} · ${r.failures.slice(0, 3).join(" · ")}${r.failures.length > 3 ? " …" : ""}`);
}

/** Recover a status from prose when structured output failed ("Status: blocked" …). */
function fromText(text: string): { status: string; summary: string; concerns?: string[]; blockedReason?: string } | undefined {
  if (!text.trim()) return undefined;
  const m = /status\W{0,6}(done|blocked)\b/i.exec(text);
  if (!m) return undefined;
  const status = m[1]!.toLowerCase();
  return { status, summary: text.trim(), blockedReason: status === "blocked" ? text.trim() : undefined };
}

function stop(run: Run, reason: string, history: { attempt: number; failures: string[] }[], agentText = ""): false {
  fail(reason);
  const detail = [
    `## Attempts`,
    ...history.map((h) => `- Attempt ${h.attempt}: ${h.failures.length} failure(s)\n${h.failures.map((f) => `  - ${f}`).join("\n")}`),
    ``,
    ...(agentText ? [`## The coding agent's last message`, ``, agentText.trim(), ``] : []),
    `## Suggested next step`,
    `Open the worktree (${run.state.worktree}), read the last transcript (transcript.code.*.jsonl in the run folder), and either`,
    `fix it by hand, amend the design (factory resume ${run.state.id} --from design), or close the run.`,
  ].join("\n");
  run.escalate("code", reason, detail);
  return false;
}
