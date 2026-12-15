import { writeFileSync } from "node:fs";
import { BudgetExceeded, callAgent, prompt, type Ctx } from "../context.js";
import type { ReviewFinding, Run } from "../run.js";
import { reviewSchema } from "../schemas.js";
import { diffGate, writeGuardConfig } from "../policy.js";
import { diff, head } from "../git.js";
import { renderDesign } from "./design.js";
import { banner, c, info, ok } from "../util/term.js";

/**
 * Stage 6: independent review. A different model call, fresh context, no
 * access to the coder's reasoning, read-only. It sees the design and the
 * diff and can read the whole codebase. Findings are severity- and
 * confidence-rated; only high-confidence blockers/majors go back for a fix.
 */
export async function review(ctx: Ctx, run: Run): Promise<{ blocking: ReviewFinding[]; all: ReviewFinding[]; escalated?: boolean }> {
  const s = run.state;
  banner("review", "fresh-context reviewer · read-only");
  run.log("review", "stage_start", {});
  const guard = writeGuardConfig(run, ctx.policy, "review");
  const before = await head(s.worktree);
  const d = await diff(s.worktree, s.baseCommit);
  const system = prompt(ctx, "reviewer", {
    DESIGN: renderDesign(s.ticket.id, s.design!.doc!),
    DIFF: d,
    VERIFY: s.verify ? `${s.verify.summary} (typecheck, full unit suite, Playwright browser suite)` : "(not run)",
    AUTHOR_NOTES: s.review?.blocking && s.code?.concerns?.length
      ? `This is a re-review. You raised blocking findings last time. The coding agent disputed some instead of changing the code:\n\n${s.code.concerns.map((x) => `- ${x}`).join("\n")}\n\nJudge each rebuttal on the evidence. Drop a finding only if the rebuttal is right.`
      : s.review?.blocking
        ? "This is a re-review after a fix round. Check that each earlier blocking finding is actually resolved."
        : "(first review)",
  });

  let res;
  try {
    res = await callAgent(ctx, run, "review", {
      role: "review",
      systemPrompt: system,
      prompt: `Review the change for ${s.ticket.id}. Base commit: ${s.baseCommit}.`,
      tools: ["Read", "Grep", "Glob", "Bash"],
      allowedCommands: ctx.policy.commands.allowed.filter((x) => x.startsWith("git ")),
      guardConfigPath: guard.path,
      jsonSchema: reviewSchema,
      effort: "high",
    });
  } catch (e) {
    // Fail closed: a change the reviewer never saw does not go to a PR as if it had been reviewed.
    if (e instanceof BudgetExceeded) {
      run.escalate("review", "Independent review could not run within budget", `${e.message}\n\nRaise the review budget through a policy PR, or resume to retry: factory resume ${s.id}`);
      return { blocking: [], all: [], escalated: true };
    }
    throw e;
  }
  await diffGate(run, ctx.cfg, guard.cfg, before); // a read-only stage must leave no trace

  if (!res.structured) {
    // Fail closed again: no machine-readable verdict is not the same as "approve".
    run.escalate(
      "review",
      "The reviewer returned no verdict",
      `The review agent ended without a structured verdict${res.error ? ` (${res.error})` : ""}. Its last message:\n\n${res.text || "(none)"}\n\nResume to retry: factory resume ${s.id}`,
    );
    return { blocking: [], all: [], escalated: true };
  }
  const out = res.structured as {
    verdict: string;
    summary: string;
    findings: ReviewFinding[];
  };
  const all = out.findings ?? [];
  const blocking = all.filter((f) => (f.severity === "blocker" || f.severity === "major") && f.confidence === "high");
  const prior = s.review;
  s.review = { verdict: out.verdict, findings: all, fixRounds: prior?.fixRounds ?? 0, reviewedCommit: await head(s.worktree), blocking: blocking.length };
  run.save();
  writeFileSync(run.path("review.json"), JSON.stringify(out, null, 2));

  info(out.summary);
  for (const f of all) {
    const tag = { blocker: c.red, major: c.yellow, minor: c.blue, nit: c.gray }[f.severity](f.severity.toUpperCase().padEnd(7));
    info(`${tag} ${c.gray(`[${f.confidence}]`)} ${f.title} ${c.gray(`${f.file}${f.line ? ":" + f.line : ""}`)}`);
  }
  if (!all.length) ok("No findings.");
  run.log("review", "stage_end", {
    verdict: out.verdict,
    counts: countBy(all.map((f) => f.severity)),
    blocking: blocking.length,
  });
  return { blocking, all };
}

export function findingsAsFeedback(findings: ReviewFinding[]): string {
  return [
    "An independent reviewer found the following problems in your change. Fix each one, or if you are confident a finding is wrong,",
    "leave the code and explain why in `concerns`. Keep the locked tests passing.",
    "",
    ...findings.map(
      (f, i) => `${i + 1}. [${f.severity}] ${f.title} (${f.file}${f.line ? ":" + f.line : ""})\n   ${f.detail}\n   Suggested fix: ${f.suggestedFix}`,
    ),
  ].join("\n");
}

function countBy(xs: string[]): Record<string, number> {
  return xs.reduce<Record<string, number>>((m, x) => ((m[x] = (m[x] ?? 0) + 1), m), {});
}
