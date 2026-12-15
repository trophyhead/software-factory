import type { Ctx } from "./context.js";
import type { Run } from "./run.js";
import { design } from "./stages/design.js";
import { writeTests } from "./stages/tests.js";
import { codeLoop } from "./stages/code.js";
import { verify } from "./stages/verify.js";
import { review, findingsAsFeedback } from "./stages/review.js";
import { openPr } from "./stages/pr.js";
import { Asker } from "./util/ask.js";
import { c, usd } from "./util/term.js";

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
      if (opts.until && s.status === opts.until) return finish(run);
      switch (s.status) {
        case "design":
        case "awaiting-approval":
          if (!(await design(ctx, run, asker))) return finish(run);
          break;
        case "tests":
          if (!(await writeTests(ctx, run))) return finish(run);
          break;
        case "code":
          if (!(await codeLoop(ctx, run))) return finish(run);
          break;
        case "verify": {
          const v = await verify(ctx, run);
          if (v.ok) {
            run.setStatus(s.review ? "pr" : "review");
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
          if (!fixed) return finish(run);
          const again = await verify(ctx, run);
          if (!again.ok) {
            run.escalate("verify", "Verification still failing after a fix round", again.failures.join("\n"));
            return finish(run);
          }
          run.setStatus(s.review ? "pr" : "review");
          break;
        }
        case "review": {
          const r = await review(ctx, run);
          const rounds = s.review?.fixRounds ?? 0;
          if (r.blocking.length && rounds < ctx.policy.loop.maxReviewFixRounds) {
            s.review!.fixRounds = rounds + 1;
            run.save();
            const fixed = await codeLoop(ctx, run, findingsAsFeedback(r.blocking), "address review findings");
            if (!fixed) return finish(run);
            // codeLoop leaves us at "verify"; verify then goes straight to PR (s.review is set).
            break;
          }
          run.setStatus("pr");
          break;
        }
        case "pr":
          await openPr(ctx, run);
          break;
        case "done":
        case "escalated":
          return finish(run);
        default:
          throw new Error(`Cannot advance from status "${s.status}"`);
      }
    }
  } catch (err) {
    run.log(s.status, "escalation", { reason: "orchestrator error", detail: String((err as Error).message ?? err) });
    throw err;
  }
}

function finish(run: Run): void {
  const s = run.state;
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
