import type { Ctx } from "./context.js";
import type { Run } from "./run.js";
import { design } from "./stages/design.js";
import { writeTests } from "./stages/tests.js";
import { codeLoop } from "./stages/code.js";
import { verify } from "./stages/verify.js";
import { review, findingsAsFeedback } from "./stages/review.js";
import { openPr } from "./stages/pr.js";
import { Asker } from "./util/ask.js";
import { head } from "./git.js";
import { c, usd, warn } from "./util/term.js";

/**
 * The state machine. Each stage persists its result, so `factory resume <run>`
 * continues from wherever a run stopped (an escalation, a rejected design,
 * a closed terminal).
 *
 *   design ─gate─► tests ─► code ⇄ verify ─► review ─(fix round)─► verify ─► pr ─gate─► human merge
 */
export async function advance(ctx: Ctx, run: Run, opts: { until?: string } = {}): Promise<void> {
  const asker = new Asker(ctx.script?.answers);
  const s = run.state;
  try {
    for (;;) {
      if (opts.until && s.status === opts.until) return finish(ctx, run);
      switch (s.status) {
        case "design":
        case "awaiting-approval":
          if (!(await design(ctx, run, asker))) return finish(ctx, run);
          break;
        case "tests":
          if (!(await writeTests(ctx, run))) return finish(ctx, run);
          break;
        case "code":
          if (!(await codeLoop(ctx, run))) return finish(ctx, run);
          break;
        case "verify": {
          const v = await verify(ctx, run);
          if (v.ok) {
            run.setStatus(nextAfterVerify(s.review, await head(s.worktree)));
            break;
          }
          // Verification failed in the full environment: one bounded round back to the coder.
          run.log("verify", "loop", { sentBackToCode: true, failures: v.failures });
          const fixed = await codeLoop(
            ctx,
            run,
            `Full verification (including browser tests against a real database) failed after your change:\n\n${v.failures.map((f) => `- ${f}`).join("\n")}\n\nOutput:\n${v.output}`,
            "fix verification failures",
          );
          if (!fixed) return finish(ctx, run);
          const again = await verify(ctx, run);
          if (!again.ok) {
            run.escalate("verify", "Verification still failing after a fix round", again.failures.join("\n"));
            return finish(ctx, run);
          }
          run.setStatus(nextAfterVerify(s.review, await head(s.worktree)));
          break;
        }
        case "review": {
          const r = await review(ctx, run);
          if (r.escalated) return finish(ctx, run);
          const rounds = s.review?.fixRounds ?? 0;
          if (r.blocking.length && rounds < ctx.policy.loop.maxReviewFixRounds) {
            s.review!.fixRounds = rounds + 1;
            run.save();
            const fixed = await codeLoop(ctx, run, findingsAsFeedback(r.blocking), "address review findings");
            if (!fixed) return finish(ctx, run);
            // codeLoop leaves us at "verify"; the fixed code then goes back to the reviewer.
            break;
          }
          if (r.blocking.length) {
            run.escalate(
              "review",
              `Blocking review findings remain after ${rounds} fix round(s)`,
              findingsAsFeedback(r.blocking),
            );
            return finish(ctx, run);
          }
          run.setStatus("pr");
          break;
        }
        case "pr":
          await openPr(ctx, run);
          break;
        case "done":
        case "escalated":
          return finish(ctx, run);
        default:
          throw new Error(`Cannot advance from status "${s.status}"`);
      }
    }
  } catch (err) {
    run.log(s.status, "escalation", { reason: "orchestrator error", detail: String((err as Error).message ?? err) });
    throw err;
  }
}

async function finish(ctx: Ctx, run: Run): Promise<void> {
  const s = run.state;
  if (s.status === "escalated" && s.escalation && !s.escalation.notified) await notifyEscalation(ctx, run);
  console.log("");
  if (s.status === "done") {
    console.log(c.green(c.bold(`✔ Run ${s.id} complete`)) + c.gray(` · ${usd(run.costUsd())} API-equivalent · awaiting human review`));
  } else if (s.status === "escalated") {
    console.log(c.yellow(c.bold(`⚠ Run ${s.id} escalated at ${s.escalation?.stage}: ${s.escalation?.reason}`)));
    console.log(c.gray(`  Details: ${run.path("ESCALATION.md")} · spent ${usd(run.costUsd())}`));
  } else {
    console.log(c.gray(`Run ${s.id} paused at "${s.status}". Continue with: npm run factory -- resume ${s.id}`));
  }
}

/**
 * Only code whose latest review was clean goes to a PR. Anything else goes back
 * to the reviewer: unreviewed code, code changed since the review, and code
 * the coder left unchanged because it disputed a blocking finding. Blockers
 * that survive the fix rounds escalate.
 */
export function nextAfterVerify(review: { reviewedCommit?: string; blocking?: number } | undefined, headCommit: string): "review" | "pr" {
  return review?.reviewedCommit === headCommit && review.blocking === 0 ? "pr" : "review";
}

/**
 * A stopped run is posted to the ticket, so the people watching the board see
 * it without opening a terminal. A tracker outage never fails the run: the
 * escalation is already in ESCALATION.md and the ledger.
 */
export async function notifyEscalation(ctx: Ctx, run: Run): Promise<void> {
  const s = run.state;
  if (s.status !== "escalated" || !s.escalation || s.escalation.notified) return;
  const e = s.escalation!;
  const detail = e.detail.length > 6000 ? e.detail.slice(0, 6000) + "\n…(truncated; full text in ESCALATION.md)" : e.detail;
  const note = [
    `**software-factory · run stopped, needs a human**`,
    ``,
    `**Stage:** ${e.stage} · **Why:** ${e.reason}`,
    ``,
    detail,
    ``,
    e.stage === "design"
      ? `**Next step** (${s.developer}): get the approvals or answers above, then reopen the design with \`factory resume ${s.id} --from design\` and answer with \`factory reply ${s.id} "..."\`. Nothing has been built.`
      : `**Next step** (${s.developer}): read \`ESCALATION.md\` for run \`${s.id}\`, then \`factory resume ${s.id}\`, \`resume --from design\` if the design needs to change, or take over the branch \`${s.branch}\` by hand.`,
    `**Spent so far:** ${usd(run.costUsd())} (API list-price equivalent)`,
  ].join("\n");
  try {
    await ctx.tracker.comment(s.ticket.id, note);
    e.notified = true;
    run.save();
    run.log(e.stage, "tracker", { action: "comment", kind: "escalation" });
  } catch (err) {
    warn(`Could not post the escalation to ${s.ticket.id}: ${(err as Error).message}`);
  }
}
