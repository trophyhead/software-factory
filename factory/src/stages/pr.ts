import { writeFileSync } from "node:fs";
import { BudgetExceeded, callAgent, prompt, type Ctx } from "../context.js";
import type { Run } from "../run.js";
import { prSchema } from "../schemas.js";
import { writeGuardConfig } from "../policy.js";
import { diffStat, log } from "../git.js";
import { exec } from "../util/exec.js";
import { factoryRecord } from "../report.js";
import { renderDesign } from "./design.js";
import { banner, c, gate, info, ok, warn } from "../util/term.js";

/**
 * Stage 7: PR + tracker write-back. A cheap model writes the prose; the
 * orchestrator appends the facts. Agents never push to the base branch: the
 * branch is pushed as a draft PR and HUMAN GATE 2 is the merge, enforced by
 * branch protection on the remote, not by trust.
 */
export async function openPr(ctx: Ctx, run: Run): Promise<void> {
  const s = run.state;
  banner("pr", "description · ticket write-back · hand-off to human review");
  run.log("pr", "stage_start", {});
  const guard = writeGuardConfig(run, ctx.policy, "pr");
  const stat = await diffStat(s.worktree, s.baseCommit);
  const findings = (s.review?.findings ?? [])
    .map((f) => `- [${f.severity}/${f.confidence}] ${f.title} (${f.file}${f.line ? ":" + f.line : ""}): ${f.detail}`)
    .join("\n");

  let title = `${s.ticket.id}: ${s.ticket.title}`;
  let body = "";
  let ticketComment = "";
  try {
    const res = await callAgent(ctx, run, "pr", {
      role: "pr",
      systemPrompt: prompt(ctx, "pr-writer", {
        TICKET: `${s.ticket.id} (${s.ticket.type}): ${s.ticket.title}\n\n${s.ticket.body}`,
        DESIGN: renderDesign(s.ticket.id, s.design!.doc!),
        DIFFSTAT: stat,
        VERIFY: s.verify?.summary ?? "",
        FINDINGS: findings || "(none)",
      }),
      prompt: "Write the PR title, PR body and ticket comment.",
      tools: [],
      guardConfigPath: guard.path,
      jsonSchema: prSchema,
      effort: "low",
    });
    if (res.structured) ({ title, body, ticketComment } = res.structured);
  } catch (e) {
    if (!(e instanceof BudgetExceeded)) throw e;
    warn("PR writer skipped (budget). Falling back to a factual description.");
  }

  const commits = await log(s.worktree, s.baseCommit);
  const full = [
    body.trim(),
    ...(ctx.tracker.kind === "github" ? [``, `Closes #${s.ticket.id}`] : s.ticket.url ? [``, `Ticket: ${s.ticket.url}`] : []),
    ``,
    `### Commits`,
    "```",
    commits,
    "```",
    ``,
    factoryRecord(run),
    ``,
    `<details><summary>Approved design (${s.ticket.id})</summary>`,
    ``,
    renderDesign(s.ticket.id, s.design!.doc!),
    `</details>`,
    ``,
    `---`,
    `Opened by software-factory. **A human reviews and merges.** The factory never pushes to \`${ctx.cfg.target.baseBranch}\`.`,
  ].join("\n");
  const bodyPath = run.path("PR.md");
  writeFileSync(bodyPath, `# ${title}\n\n${full}\n`);
  s.pr = { title, bodyPath };
  run.save();
  ok(`PR description written ${c.gray(bodyPath)}`);

  if (ctx.cfg.pr.push) {
    const push = await exec("git", ["push", "-u", "origin", s.branch], { cwd: s.worktree });
    if (push.code === 0) {
      const pr = await exec(
        "gh",
        ["pr", "create", ...(ctx.cfg.pr.draft ? ["--draft"] : []), "--base", ctx.cfg.target.baseBranch, "--head", s.branch, "--title", title, "--body-file", bodyPath],
        { cwd: s.worktree },
      );
      if (pr.code === 0) {
        s.pr.url = pr.stdout.trim().split(/\s+/).pop();
        run.save();
        ok(`Draft PR opened: ${c.bold(s.pr.url ?? "")}`);
      } else warn(`gh pr create failed: ${pr.stderr.trim()}`);
    } else warn(`git push failed: ${push.stderr.trim()}`);
  } else {
    info(c.gray("pr.push is false: branch left local. Set pr.push: true to push and open a draft PR."));
  }

  const note = [
    ticketComment.trim() || `Change implemented on branch \`${s.branch}\`.`,
    ``,
    `**Status:** ready for human review${s.pr.url ? ` — ${s.pr.url}` : ` (branch \`${s.branch}\`)`}`,
    `**Checks:** ${s.verify?.summary ?? "-"}`,
    `**Factory run:** \`${s.id}\``,
  ].join("\n");
  await ctx.tracker.comment(s.ticket.id, note);
  await ctx.tracker.markInReview(s.ticket.id, s.pr.url);
  writeFileSync(run.path("ticket-comment.md"), note + "\n");
  run.log("pr", "tracker", { action: "comment+in-review", url: s.pr.url });
  ok(`Ticket ${s.ticket.id} updated in ${ctx.tracker.kind}: comment added, moved to In Review`);
  run.log("pr", "stage_end", { url: s.pr.url });

  // Environments are per-feature and disposable: tear the database down now;
  // the worktree stays until the branch merges (`factory clean <run>`).
  if (s.env) {
    await ctx.env.destroy(s.env);
    run.log("pr", "info", { teardown: s.env.resources });
    ok(`Environment torn down ${c.gray(`(${s.env.resources.container ?? s.env.kind})`)}`);
  }
  run.setStatus("done");

  gate(`human code review and merge${s.pr.url ? `: ${s.pr.url}` : ""}`);
  info(`Review the change:  git -C "${s.worktree}" log -p ${s.baseCommit.slice(0, 8)}..HEAD`);
  info(`PR description:     ${bodyPath}`);
}
