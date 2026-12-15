import { readFileSync, existsSync } from "node:fs";
import { createHash } from "node:crypto";
import { dirname, join, resolve } from "node:path";
import { homedir } from "node:os";
import { fileURLToPath } from "node:url";
import { parse } from "yaml";
import { mergePolicy, type Baseline } from "./policy-merge.js";

export interface FactoryConfig {
  root: string; // absolute path of the factory checkout
  target: { repo: string; subdir: string; baseBranch: string };
  tracker: { kind: string } & Record<string, any>;
  environment: { kind: string } & Record<string, any>;
  runtime: { kind: string } & Record<string, any>;
  toolchain: { kind: string } & Record<string, any>;
  workspace: { worktrees: string };
  pr: { push: boolean; draft: boolean };
}

export interface Policy {
  version: number;
  paths: {
    writable: string[];
    protected: { path: string; reason: string }[];
    denied: string[];
    stageOwned: Record<string, string[]>;
  };
  commands: { allowed: string[]; deniedPatterns: string[] };
  data: { pii: { table: string; column: string; mask: string }[] };
  models: Record<StageName, string>;
  loop: {
    maxCodeIterations: number;
    noProgressRepeats: number;
    maxReviewFixRounds: number;
    maxDesignTurns: number;
    stageTimeoutMinutes: number;
  };
  budgets: {
    perStageUsd: Record<string, number>;
    perRunUsd: number;
    perDeveloperDailyUsd: number;
    warnAtFraction: number;
  };
}

export type StageName = "design" | "tests" | "code" | "review" | "pr";

/** Expand ${ENV_VAR} references so secrets stay out of the config file. */
function expandEnv(value: unknown): unknown {
  if (typeof value === "string") {
    return value.replace(/\$\{([A-Z0-9_]+)\}/g, (_, k: string) => process.env[k] ?? "");
  }
  if (Array.isArray(value)) return value.map(expandEnv);
  if (value && typeof value === "object") {
    return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, expandEnv(v)]));
  }
  return value;
}

export function findFactoryRoot(start = process.cwd()): string {
  let dir = resolve(start);
  for (;;) {
    if (existsSync(join(dir, "factory.config.yaml"))) return dir;
    const parent = resolve(dir, "..");
    if (parent === dir) throw new Error("factory.config.yaml not found (run from the factory checkout).");
    dir = parent;
  }
}

export function loadConfig(root = findFactoryRoot()): FactoryConfig {
  const raw = expandEnv(parse(readFileSync(join(root, "factory.config.yaml"), "utf8"))) as any;
  const worktrees = String(raw.workspace?.worktrees ?? "~/.software-factory/worktrees").replace(/^~/, homedir());
  return { ...raw, root, workspace: { worktrees } };
}

/** The org baseline ships with the engine, not with any project. */
export const BASELINE_PATH = resolve(dirname(fileURLToPath(import.meta.url)), "..", "baseline.policy.yaml");

export interface PolicyReport {
  policy: Policy;
  adjustments: string[];
  sources: { baseline: string; project: string };
}

/**
 * The effective policy: the project's factory.policy.yaml merged onto the
 * org baseline, strictest rule winning. Both files are required: an engine
 * without its baseline refuses to run rather than run unconstrained.
 */
export function loadPolicyReport(root: string): PolicyReport {
  const projectPath = join(root, "factory.policy.yaml");
  if (!existsSync(BASELINE_PATH)) throw new Error(`Org baseline policy missing (${BASELINE_PATH}). Refusing to run without it.`);
  const baselineText = readFileSync(BASELINE_PATH, "utf8");
  const projectText = readFileSync(projectPath, "utf8");
  const { policy, adjustments } = mergePolicy(parse(baselineText) as Baseline, parse(projectText) as Policy);
  const sha = (t: string) => createHash("sha256").update(t).digest("hex").slice(0, 12);
  return { policy, adjustments, sources: { baseline: sha(baselineText), project: sha(projectText) } };
}

export function loadPolicy(root: string): Policy {
  return loadPolicyReport(root).policy;
}

/** Absolute project root of the target inside the main checkout. */
export function targetRoot(cfg: FactoryConfig): string {
  return resolve(cfg.root, cfg.target.repo, cfg.target.subdir);
}
