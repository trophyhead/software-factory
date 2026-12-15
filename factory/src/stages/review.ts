import { writeFileSync } from "node:fs";
import { BudgetExceeded, callAgent, prompt, type Ctx } from "../context.js";
import type { ReviewFinding, Run } from "../run.js";
import { reviewSchema } from "../schemas.js";
import { diffGate, writeGuardConfig } from "../policy.js";
import { diff, head } from "../git.js";
import { renderDesign } from "./design.js";
import { banner, c, info, ok, warn } from "../util/term.js";

/**
 * Stage 6: independent review. A different model call, fresh context, no
 * access to the coder's reasoning, read-only. It sees the design and the
 * diff and can read the whole codebase. Findings are severity- and
 * confidence-rated; only high-confidence blockers/majors go back for a fix.
 */
export async function review(ctx: Ctx, run: Run): Promise<{ blocking: ReviewFinding[]; all: ReviewFinding[] }> {
  const s = run.state;
  banner("review", "fresh-context reviewer · read-only");
  run.log("review", "stage_start", {});
  const guard = writeGuardConfig(run, ctx.policy, "review");
  const before = await head(s.worktree);
  const d = await diff(s.worktree, s.baseCommit);
  const system = prompt(ctx, "reviewer", { DESIGN: renderDesign(s.ticket.id, s.design!.doc!), DIFF: d });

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
    if (e instanceof BudgetExceeded) {
      warn(`Review skipped: ${e.message} The human reviewer is told in the PR.`);
      return { blocking: [], all: [] };
    }
    throw e;
  }
  await diffGate(run, ctx.cfg, guard.cfg, before); // a read-only stage must leave no trace

  const out = (res.structured ?? { verdict: "approve", summary: "(no structured output)", findings: [] }) as {
    verdict: string;
    summary: string;
    findings: ReviewFinding[];
  };
  const all = out.findings ?? [];
  const blocking = all.filter((f) => (f.severity === "blocker" || f.severity === "major") && f.confidence === "high");
  const prior = s.review;
  s.review = { verdict: out.verdict, findings: all, fixRounds: prior?.fixRounds ?? 0 };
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
