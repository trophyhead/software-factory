import { createHash } from "node:crypto";
import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { join } from "node:path";
import type { FactoryConfig, Policy } from "./config.js";
import type { Run } from "./run.js";
import { checkPath, firstMatch, normalizePath, type GuardConfig, type Decision } from "./policy-core.mjs";
import { changedFiles, restorePaths } from "./git.js";

export type Stage = "design" | "tests" | "code" | "review" | "pr";

/**
 * Resolve the org policy into the concrete rule set for one stage of one run,
 * and write it where the guard hook can read it.
 */
export function writeGuardConfig(run: Run, policy: Policy, stage: Stage): { path: string; cfg: GuardConfig } {
  const s = run.state;
  const base: GuardConfig = {
    runId: s.id,
    stage,
    root: s.projectRoot,
    ledgerPath: run.ledgerPath,
    writable: policy.paths.writable,
    protected: policy.paths.protected,
    denied: policy.paths.denied,
    approvedProtected: s.design?.approval?.approvedProtected ?? [],
    commands: { allowed: [], deniedPatterns: policy.commands.deniedPatterns },
  };
  let cfg: GuardConfig;
  switch (stage) {
    case "design":
    case "pr":
      cfg = { ...base, readOnly: true };
      break;
    case "review":
      cfg = {
        ...base,
        readOnly: true,
        commands: { ...base.commands, allowed: policy.commands.allowed.filter((c) => c.startsWith("git ")) },
      };
      break;
    case "tests":
      cfg = {
        ...base,
        stageWritable: policy.paths.stageOwned.tests ?? ["tests/**"],
        commands: { ...base.commands, allowed: policy.commands.allowed },
      };
      break;
    case "code":
      cfg = {
        ...base,
        lockedFiles: s.tests?.lockedFiles ?? {},
        commands: { ...base.commands, allowed: policy.commands.allowed },
      };
      break;
  }
  const path = run.path(`guard.${stage}.json`);
  writeFileSync(path, JSON.stringify(cfg, null, 2));
  return { path, cfg };
}

export interface DiffGateResult {
  ok: boolean;
  changed: string[];
  violations: { path: string; decision: Decision }[];
  outsideDesign: string[];
  tamperedLocks: string[];
}

/**
 * Layer 2 of enforcement: inspect what ACTUALLY changed on disk since the stage
 * began, independent of which harness or model produced it. Violations are
 * reverted, so a bad change can never reach a commit.
 */
export async function diffGate(
  run: Run,
  cfg: FactoryConfig,
  guard: GuardConfig,
  since: string,
  opts: { revert: boolean } = { revert: true },
): Promise<DiffGateResult> {
  const s = run.state;
  const prefix = normalizePath(cfg.target.subdir).replace(/\/$/, "") + "/";
  const repoRel = await changedFiles(s.worktree, since);
  const violations: DiffGateResult["violations"] = [];
  const changed: string[] = [];
  for (const f of repoRel) {
    const rel = f.startsWith(prefix) ? f.slice(prefix.length) : null;
    if (rel !== null) changed.push(rel);
    // Read-only stages must leave no trace; others are judged as writes.
    const decision = checkPath(guard, rel, "write");
    if (!decision.allowed) violations.push({ path: f, decision });
  }

  const tamperedLocks: string[] = [];
  for (const [rel, sha] of Object.entries(guard.lockedFiles ?? {})) {
    const abs = join(s.projectRoot, rel);
    if (!existsSync(abs) || sha256File(abs) !== sha) tamperedLocks.push(rel);
  }

  const planned = (s.design?.doc?.filesToChange ?? []).map((f) => f.path);
  const plannedGlobs = [...planned, ...(s.design?.doc?.scope.writePaths ?? [])];
  const outsideDesign = changed.filter((p) => plannedGlobs.length > 0 && !firstMatch(p, plannedGlobs) && !/\.(test|spec)\./.test(p));

  if (opts.revert && violations.length) {
    await restorePaths(s.worktree, since, violations.map((v) => v.path));
  }
  const result = { ok: violations.length === 0 && tamperedLocks.length === 0, changed, violations, outsideDesign, tamperedLocks };
  run.log(guard.stage, "diff_gate", {
    ok: result.ok,
    changed,
    violations: violations.map((v) => ({ path: v.path, rule: v.decision.rule })),
    outsideDesign,
    tamperedLocks,
  });
  return result;
}

export function sha256File(path: string): string {
  return createHash("sha256").update(readFileSync(path)).digest("hex");
}

export function sha256(text: string): string {
  return createHash("sha256").update(text).digest("hex");
}

/** A compact, model-readable summary of the policy for prompts. */
export function policyBrief(policy: Policy, approvedProtected: string[] = []): string {
  const p = policy.paths;
  return [
    `Writable paths: ${p.writable.join(", ")}`,
    `Protected paths (need explicit developer approval during design):`,
    ...p.protected.map((x) => `  - ${x.path}: ${x.reason}${firstMatch(x.path, approvedProtected) || approvedProtected.includes(x.path) ? "  [APPROVED for this run]" : ""}`),
    `Denied paths (never readable or writable): ${p.denied.join(", ")}`,
    `New dependencies: not allowed unless approved in design.`,
    `Allowed commands: ${policy.commands.allowed.join(", ")} (one plain command at a time; no pipes, redirects or chaining)`,
  ].join("\n");
}
