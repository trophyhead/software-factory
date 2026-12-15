import { writeFileSync } from "node:fs";
import { callAgent, prompt, type Ctx } from "../context.js";
import type { DesignDoc, Run } from "../run.js";
import { designTurnSchema } from "../schemas.js";
import { policyBrief, sha256, writeGuardConfig } from "../policy.js";
import { firstMatch } from "../policy-core.mjs";
import { Asker } from "../util/ask.js";
import { banner, c, fail, gate, indent, info, ok, warn } from "../util/term.js";

const APPROVE_WORDS = /^(approve|approved|lgtm|yes|y|agreed|ship it)\.?$/i;

interface Turn {
  status: "questions" | "proposal" | "agreed" | "blocked";
  message: string;
  questions?: string[];
  design?: DesignDoc;
}

/**
 * Stage 2: the design dialogue. Turn-based on purpose: the orchestrator owns
 * the loop (and the budget, and the turn cap), the agent owns the thinking,
 * the developer owns every decision. Ends at HUMAN GATE 1.
 *
 * Two ways to hold the conversation:
 *   - synchronous: `factory start` asks in the terminal (this function)
 *   - asynchronous: `factory reply <run> "..."` one turn at a time, then
 *     `factory approve <run>` (useful when the answer needs a colleague first)
 */
export async function design(ctx: Ctx, run: Run, asker: Asker): Promise<boolean> {
  const s = run.state;
  banner("design", `design agent ⇄ ${s.developer}`);
  let message: string | undefined = s.design?.sessionId ? undefined : openingMessage(run);
  const doc = s.design?.pending;

  if (message === undefined && doc) {
    // Resuming with a proposal on the table.
    console.log(indent(renderDesign(s.ticket.id, doc), c.gray("  │ ")));
    const a = await asker.ask("Reply with changes, or type `approve` to accept this design.");
    if (APPROVE_WORDS.test(a)) return approveGate(ctx, run, asker);
    message = a;
  } else if (message === undefined) {
    message = await asker.ask("Your answer:");
  }

  for (;;) {
    const turn = await designTurn(ctx, run, message);
    if (!turn) return false;
    if (turn.status === "blocked") return false;
    if (turn.status === "agreed") return approveGate(ctx, run, asker);
    if (turn.status === "proposal") {
      const a = await asker.ask("Reply with changes, or type `approve` to accept this design.");
      if (APPROVE_WORDS.test(a)) return approveGate(ctx, run, asker);
      message = a;
      continue;
    }
    message = await asker.ask("Your answer:");
  }
}

function openingMessage(run: Run): string {
  const t = run.state.ticket;
  return (
    `Ticket ${t.id} (${t.type}): ${t.title}\n\n${t.body}\n\n` +
    `Investigate the codebase, then start the design conversation with the developer.`
  );
}

/** One round trip with the design agent. Returns undefined if the run escalated. */
export async function designTurn(ctx: Ctx, run: Run, developerMessage?: string): Promise<Turn | undefined> {
  const s = run.state;
  s.design ??= { turns: 0 };
  if (s.design.turns === 0) run.log("design", "stage_start", {});
  if (s.design.turns >= ctx.policy.loop.maxDesignTurns) {
    run.escalate("design", "Design dialogue hit the turn cap without agreement", `Turns: ${s.design.turns}`);
    return undefined;
  }
  const message = developerMessage ?? openingMessage(run);
  const guard = writeGuardConfig(run, ctx.policy, "design");
  info(c.gray(s.design.turns === 0 ? "Design agent is reading the codebase…" : "Design agent is thinking…"));
  const res = await callAgent(ctx, run, "design", {
    role: "design",
    systemPrompt: prompt(ctx, "design", { POLICY: policyBrief(ctx.policy) }),
    prompt: message,
    tools: ["Read", "Grep", "Glob"],
    guardConfigPath: guard.path,
    resumeSessionId: s.design.sessionId,
    jsonSchema: designTurnSchema,
    effort: "high",
  });
  s.design.turns++;
  s.design.sessionId = res.sessionId ?? s.design.sessionId;
  const turn = res.structured as Turn | undefined;
  if (!res.ok || !turn) {
    run.escalate("design", "Design agent did not return a valid turn", res.error ?? res.text);
    return undefined;
  }
  if (turn.design) s.design.pending = turn.design;
  run.save();
  // Questions live in their own field; make sure the developer always sees them.
  const qs = (turn.questions ?? []).filter((q) => !turn.message.includes(q.slice(0, 40)));
  if (qs.length) turn.message = `${turn.message.trim()}\n\n${qs.map((q, i) => `${i + 1}. ${q}`).join("\n")}`;

  // The dialogue itself is part of the audit trail.
  const log = run.path("design-dialogue.md");
  const entry =
    (developerMessage ? `\n**${s.developer}:** ${developerMessage}\n` : "") +
    `\n**Design agent** _(turn ${s.design.turns}, ${turn.status})_:\n\n${turn.message.trim()}\n`;
  writeFileSync(log, entry, { flag: "a" });

  console.log("");
  console.log(indent(turn.message.trim(), c.blue("  ┃ ")));
  console.log("");
  if (turn.status === "proposal" && turn.design) {
    console.log(indent(renderDesign(s.ticket.id, turn.design), c.gray("  │ ")));
  }
  if (turn.status === "blocked") {
    run.escalate("design", "Design agent: cannot proceed within policy", turn.message);
  }
  return turn;
}

/** HUMAN GATE 1: policy check of what the design asks for, then explicit approval. */
export async function approveGate(ctx: Ctx, run: Run, asker: Asker, mode?: "interactive" | "scripted" | "cli"): Promise<boolean> {
  const s = run.state;
  const doc = s.design?.pending;
  if (!doc) {
    fail("There is no design proposal to approve yet.");
    return false;
  }
  run.setStatus("awaiting-approval");
  writeFileSync(run.path("design.md"), renderDesign(s.ticket.id, doc));
  gate("approve the design before any code is written");
  info(`Design written to ${c.gray(run.path("design.md"))}`);

  const approvedProtected: string[] = [];
  for (const req of doc.scope.protectedPathsRequested) {
    const rule = ctx.policy.paths.protected.find((p) => p.path === req.path || firstMatch(req.path, [p.path]));
    if (!rule) continue;
    warn(`Design requests protected path ${c.bold(req.path)} — policy: ${rule.reason}`);
    const a = await asker.ask(`Type the path to approve this exception (or "no"):`);
    const decision = a === req.path ? "approved" : "refused";
    if (decision === "approved") approvedProtected.push(req.path);
    else warn(`Not approved. The coding agent will be blocked from ${req.path}.`);
    run.log("design", "gate", { gate: "protected-path", path: req.path, decision, by: s.developer });
  }
  const deniedHits = doc.scope.writePaths.filter((p) => firstMatch(p, ctx.policy.paths.denied));
  if (deniedHits.length) {
    fail(`Design asks to write denied paths: ${deniedHits.join(", ")}. Policy allows no exceptions for these.`);
    run.escalate("design", "Design requires denied paths", deniedHits.join("\n"));
    return false;
  }
  if (doc.scope.newDependencies.length) {
    warn(`Design adds dependencies: ${doc.scope.newDependencies.join(", ")}. The lockfile is denied to agents; a human must add them first.`);
  }

  const answer = await asker.ask(`Approve this design and start the build? [y/N]`);
  if (!/^y(es)?$/i.test(answer)) {
    run.log("design", "gate", { gate: "design", decision: "rejected", by: s.developer });
    fail(`Design not approved. Continue the conversation with: factory reply ${s.id} "..."`);
    run.setStatus("design");
    return false;
  }
  s.design!.doc = doc;
  s.design!.approval = {
    by: s.developer,
    at: new Date().toISOString(),
    sha256: sha256(JSON.stringify(doc)),
    approvedProtected,
    mode: mode ?? (asker.isScripted ? "scripted" : "interactive"),
  };
  run.log("design", "gate", {
    gate: "design",
    decision: "approved",
    by: s.developer,
    mode: s.design!.approval.mode,
    sha256: s.design!.approval.sha256,
    approvedProtected,
  });
  run.log("design", "stage_end", { turns: s.design!.turns });
  run.setStatus("tests");
  ok(`Design approved by ${s.developer} ${c.gray(`(sha256 ${s.design!.approval.sha256.slice(0, 12)}…)`)}`);
  await postDesignToTicket(ctx, run);
  return true;
}

/**
 * The approved design goes on the ticket, not just into the run folder: the
 * tracker is where a product owner, a tester or an auditor looks for what was
 * decided, by whom, and what was approved as an exception.
 */
export async function postDesignToTicket(ctx: Ctx, run: Run): Promise<void> {
  const s = run.state;
  const a = s.design!.approval!;
  const exceptions = a.approvedProtected.length
    ? a.approvedProtected
        .map((p) => `- \`${p}\`: ${ctx.policy.paths.protected.find((r) => firstMatch(p, [r.path]))?.reason ?? "protected path"}`)
        .join("\n")
    : "- none";
  const note = [
    `**software-factory · design approved**`,
    ``,
    `**Approved by** ${a.by} · ${a.at} · approval mode \`${a.mode}\` · design sha256 \`${a.sha256.slice(0, 12)}\` · run \`${s.id}\``,
    ``,
    `**Protected-path exceptions approved:**`,
    exceptions,
    ``,
    renderDesign(s.ticket.id, s.design!.doc!).replace(/^# .*\n+/, ""),
    ``,
    `Tests are written from these acceptance criteria and locked before any code is written.`,
  ].join("\n");
  try {
    await ctx.tracker.comment(s.ticket.id, note);
    run.log("design", "tracker", { action: "comment", kind: "design-approved" });
  } catch (err) {
    warn(`Could not post the approved design to ${s.ticket.id}: ${(err as Error).message}`);
  }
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
