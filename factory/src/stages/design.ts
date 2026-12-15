import { writeFileSync } from "node:fs";
import { callAgent, prompt, type Ctx } from "../context.js";
import type { DesignDoc, Run } from "../run.js";
import { designTurnSchema } from "../schemas.js";
import { policyBrief, sha256, writeGuardConfig } from "../policy.js";
import { firstMatch } from "../policy-core.mjs";
import { Asker } from "../util/ask.js";
import { banner, c, fail, gate, indent, info, ok, warn } from "../util/term.js";

const APPROVE_WORDS = /^(approve|approved|lgtm|yes|y|agreed|ship it)\.?$/i;

/**
 * Stage 2: the design dialogue. Turn-based on purpose: the orchestrator owns
 * the loop (and the budget, and the turn cap), the agent owns the thinking,
 * the developer owns every decision. Ends at HUMAN GATE 1.
 */
export async function design(ctx: Ctx, run: Run, asker: Asker): Promise<boolean> {
  const s = run.state;
  banner("design", `design agent ⇄ ${s.developer}`);
  run.log("design", "stage_start", {});
  const guard = writeGuardConfig(run, ctx.policy, "design");
  const system = prompt(ctx, "design", { POLICY: policyBrief(ctx.policy) });
  s.design ??= { turns: 0 };

  let message =
    `Ticket ${s.ticket.id} (${s.ticket.type}): ${s.ticket.title}\n\n${s.ticket.body}\n\n` +
    `Investigate the codebase, then start the design conversation with the developer.`;
  let doc: DesignDoc | undefined;

  for (;;) {
    if (s.design.turns >= ctx.policy.loop.maxDesignTurns) {
      run.escalate("design", "Design dialogue hit the turn cap without agreement", `Turns: ${s.design.turns}`);
      return false;
    }
    info(c.gray(s.design.turns === 0 ? "Design agent is reading the codebase…" : "Design agent is thinking…"));
    const res = await callAgent(ctx, run, "design", {
      role: "design",
      systemPrompt: system,
      prompt: message,
      tools: ["Read", "Grep", "Glob"],
      guardConfigPath: guard.path,
      resumeSessionId: s.design.sessionId,
      jsonSchema: designTurnSchema,
      effort: "high",
    });
    s.design.turns++;
    s.design.sessionId = res.sessionId ?? s.design.sessionId;
    run.save();
    const turn = res.structured as { status: string; message: string; questions?: string[]; design?: DesignDoc } | undefined;
    if (!res.ok || !turn) {
      run.escalate("design", "Design agent did not return a valid turn", res.error ?? res.text);
      return false;
    }

    console.log("");
    console.log(indent(turn.message.trim(), c.blue("  ┃ ")));
    console.log("");
    if (turn.design) doc = turn.design;

    if (turn.status === "blocked") {
      run.escalate("design", "Design agent: cannot proceed within policy", turn.message);
      return false;
    }
    if (turn.status === "agreed" && doc) break;
    if (turn.status === "proposal" && doc) {
      console.log(indent(renderDesign(s.ticket.id, doc), c.gray("  │ ")));
      const answer = await asker.ask("Reply with changes, or type `approve` to accept this design.");
      if (APPROVE_WORDS.test(answer)) break;
      message = answer;
      continue;
    }
    message = await asker.ask("Your answer:");
  }

  // ── HUMAN GATE 1 ───────────────────────────────────────────────────────────
  run.setStatus("awaiting-approval");
  const md = renderDesign(s.ticket.id, doc!);
  writeFileSync(run.path("design.md"), md);
  gate("approve the design before any code is written");
  info(`Design written to ${c.gray(run.path("design.md"))}`);

  // Policy check on what the design asks for.
  const approvedProtected: string[] = [];
  for (const req of doc!.scope.protectedPathsRequested) {
    const rule = ctx.policy.paths.protected.find((p) => p.path === req.path || firstMatch(req.path, [p.path]));
    if (!rule) continue;
    warn(`Design requests protected path ${c.bold(req.path)} — policy: ${rule.reason}`);
    const a = await asker.ask(`Type the path to approve this exception (or "no"):`);
    if (a === req.path) {
      approvedProtected.push(req.path);
      run.log("design", "gate", { gate: "protected-path", path: req.path, decision: "approved", by: s.developer });
    } else {
      run.log("design", "gate", { gate: "protected-path", path: req.path, decision: "refused", by: s.developer });
      warn(`Not approved. The coding agent will be blocked from ${req.path}.`);
    }
  }
  const deniedHits = doc!.scope.writePaths.filter((p) => firstMatch(p, ctx.policy.paths.denied));
  if (deniedHits.length) {
    fail(`Design asks to write denied paths: ${deniedHits.join(", ")}. Policy does not allow exceptions for these.`);
    run.escalate("design", "Design requires denied paths", deniedHits.join("\n"));
    return false;
  }
  if (doc!.scope.newDependencies.length) {
    warn(`Design adds dependencies: ${doc!.scope.newDependencies.join(", ")} (lockfile is denied to agents; a human must add them).`);
  }

  const answer = await asker.ask(`Approve this design and start the build? [y/N]`);
  if (!/^y(es)?$/i.test(answer)) {
    run.log("design", "gate", { gate: "design", decision: "rejected", by: s.developer });
    fail("Design not approved. Run stays open; resume with `factory resume " + s.id + "`.");
    run.setStatus("design");
    return false;
  }
  s.design.doc = doc;
  s.design.approval = {
    by: s.developer,
    at: new Date().toISOString(),
    sha256: sha256(JSON.stringify(doc)),
    approvedProtected,
    mode: asker.isScripted ? "scripted" : "interactive",
  };
  run.log("design", "gate", {
    gate: "design",
    decision: "approved",
    by: s.developer,
    mode: s.design.approval.mode,
    sha256: s.design.approval.sha256,
    approvedProtected,
  });
  run.log("design", "stage_end", { turns: s.design.turns });
  run.setStatus("tests");
  ok(`Design approved by ${s.developer} ${c.gray(`(sha256 ${s.design.approval.sha256.slice(0, 12)}…)`)}`);
  return true;
}

export function renderDesign(ticketId: string, d: DesignDoc): string {
  const lines = [
    `# Design — ${ticketId}`,
    ``,
    `## Summary`,
    d.summary,
    ``,
    `## Approach`,
    d.approach,
    ``,
    `## Acceptance criteria`,
    ...d.acceptanceCriteria.map((a) => `- **${a.id}** (${a.testType}) ${a.statement}`),
    ``,
    `## Files to change`,
    ...d.filesToChange.map((f) => `- \`${f.path}\` — ${f.change}`),
    ``,
    `## Scope`,
    `- Write paths: ${d.scope.writePaths.map((p) => `\`${p}\``).join(", ") || "none"}`,
    `- Protected paths requested: ${d.scope.protectedPathsRequested.map((p) => `\`${p.path}\` (${p.reason})`).join(", ") || "none"}`,
    `- New dependencies: ${d.scope.newDependencies.join(", ") || "none"}`,
    `- Schema changes: ${d.scope.schemaChanges ? "yes" : "no"}`,
    `- UI impact: ${d.uiImpact ? "yes (browser tests run)" : "no"}`,
    ``,
    `## Test plan`,
    d.testPlan,
  ];
  if (d.risks.length) lines.push(``, `## Risks`, ...d.risks.map((r) => `- ${r}`));
  if (d.outOfScope.length) lines.push(``, `## Out of scope`, ...d.outOfScope.map((r) => `- ${r}`));
  if (d.refactoringSuggestions.length) lines.push(``, `## Refactoring suggestions (not in this change)`, ...d.refactoringSuggestions.map((r) => `- ${r}`));
  return lines.join("\n") + "\n";
}
