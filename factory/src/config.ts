import { readFileSync, existsSync } from "node:fs";
import { join, resolve } from "node:path";
import { homedir } from "node:os";
import { parse } from "yaml";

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

export function loadPolicy(root: string): Policy {
  return parse(readFileSync(join(root, "factory.policy.yaml"), "utf8")) as Policy;
}

/** Absolute project root of the target inside the main checkout. */
export function targetRoot(cfg: FactoryConfig): string {
  return resolve(cfg.root, cfg.target.repo, cfg.target.subdir);
}
