import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { randomBytes } from "node:crypto";
import type { Ctx } from "../context.js";
import { Run } from "../run.js";
import type { SnapshotInfo } from "../adapters/environment/types.js";
import { addWorktree, currentUser, head } from "../git.js";
import { banner, c, fail, info, ok, usd, warn } from "../util/term.js";

/** Stage 0+1: accept the ticket, cut a worktree, provision an isolated environment. */
export async function intake(ctx: Ctx, ticketId: string): Promise<Run> {
  const { cfg, policy } = ctx;
  banner("intake", ticketId);
  const ticket = await ctx.tracker.get(ticketId);
  const repo = join(cfg.root, cfg.target.repo);
  const developer = await currentUser(repo);
  info(`${c.bold(ticket.id)} ${ticket.title}  ${c.gray(`[${ticket.type}${ticket.priority ? ", " + ticket.priority : ""}]`)}`);

  // Per-developer daily ceiling, computed from the ledgers of today's runs.
  const today = new Date().toISOString().slice(0, 10);
  const spentToday = Run.list(cfg.root)
    .filter((r) => r.state.developer === developer && r.state.createdAt.startsWith(today))
    .reduce((s, r) => s + r.costUsd(), 0);
  if (spentToday >= policy.budgets.perDeveloperDailyUsd) {
    fail(`${developer} has used ${usd(spentToday)} today (cap ${usd(policy.budgets.perDeveloperDailyUsd)}).`);
    throw new Error("Daily budget reached. Raise budgets.perDeveloperDailyUsd through a policy PR if this is expected.");
  }
  if (spentToday > 0) info(c.gray(`${developer} has used ${usd(spentToday)} of ${usd(policy.budgets.perDeveloperDailyUsd)} today.`));

  const snapshot = latestSnapshot(cfg.root);
  const suffix = randomBytes(2).toString("hex");
  const id = `${ticket.id.toLowerCase().replace(/[^a-z0-9]+/g, "-")}-${suffix}`;
  const slug = ticket.title.toLowerCase().replace(/[^a-z0-9]+/g, "-").slice(0, 40).replace(/^-+|-+$/g, "");
  // The run id is in the branch name, so the same ticket can be run again without colliding.
  const branch = `factory/${ticket.id}-${suffix}-${slug}`.replace(/-+$/, "");
  const worktree = join(cfg.workspace.worktrees, id);
  const baseCommit = await head(repo, cfg.target.baseBranch);

  const run = Run.create(cfg.root, {
    id,
    ticket,
    developer,
    createdAt: new Date().toISOString(),
    status: "intake",
    branch,
    worktree,
    projectRoot: join(worktree, cfg.target.subdir),
    baseCommit,
  });
  run.log("intake", "stage_start", { ticket: ticket.id, developer, tracker: ctx.tracker.kind });
  // Which rules governed this run: both policy files' hashes, and anything the baseline overrode.
  run.log("intake", "info", { policy: ctx.policySources });
  await ctx.tracker.accept(ticket.id, developer);
  run.log("intake", "tracker", { action: "accept", status: "In Progress" });
  ok(`Run ${c.bold(id)} opened · ticket marked In Progress in ${ctx.tracker.kind}`);

  // ── Environment ────────────────────────────────────────────────────────────
  banner("environment", `${ctx.env.kind} · isolated worktree + database`);
  run.setStatus("environment");
  await addWorktree(repo, worktree, branch, baseCommit);
  ok(`Worktree ${c.gray(worktree)} on branch ${c.bold(branch)}`);

  const handle = await ctx.env.provision(id, snapshot);
  run.state.env = handle;
  run.save();
  ok(`Database ${c.bold(handle.resources.container ?? handle.kind)} restored from ${snapshot.id} ${c.gray(`(PII masked: ${snapshot.maskedColumns.length} columns)`)}`);
  const ageH = (Date.now() - Date.parse(snapshot.createdAt)) / 3_600_000;
  if (ageH > 24) warn(`Snapshot is ${ageH.toFixed(0)}h old. Run \`factory snapshot\` to refresh from canonical.`);

  const inst = await ctx.toolchain.install(run.state.projectRoot);
  if (!inst.ok) throw new Error(`Dependency install failed:\n${inst.output}`);
  ok(`Dependencies installed ${c.gray(`(${(inst.durationMs / 1000).toFixed(0)}s)`)}`);

  // Baseline: the factory refuses to start from a red build, or every later failure is ambiguous.
  const tc = await ctx.toolchain.typecheck(run.state.projectRoot);
  const ut = await ctx.toolchain.unit(run.state.projectRoot, run.path("unit-baseline.json"));
  run.log("environment", "check", { name: "baseline", typecheck: tc.ok, unit: ut.ok, counts: ut.counts });
  if (!tc.ok || !ut.ok) {
    run.escalate("environment", "Baseline is red before any change", `${tc.output}\n${ut.output}`);
    throw new Error("Baseline build is failing; fix main first.");
  }
  ok(`Baseline green · typecheck ✓ · ${ut.counts?.passed ?? "?"} unit tests ✓`);
  run.log("environment", "stage_end", { env: handle.resources, snapshot: snapshot.id });
  run.setStatus("design");
  return run;
}

export function latestSnapshot(root: string): SnapshotInfo {
  const p = join(root, ".factory", "snapshots", "latest.json");
  if (!existsSync(p)) {
    throw new Error("No sanitized snapshot yet. Run: npm run factory -- canonical:init && npm run factory -- snapshot");
  }
  return JSON.parse(readFileSync(p, "utf8")) as SnapshotInfo;
}
