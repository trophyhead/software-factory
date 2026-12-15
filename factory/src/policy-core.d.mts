export interface ProtectedPath {
  path: string;
  reason: string;
}

/** The resolved, per-stage rule set handed to both enforcement points. */
export interface GuardConfig {
  runId: string;
  stage: string;
  /** Absolute path of the project root inside the run's worktree. */
  root: string;
  /** Absolute path of the run ledger (guard appends denials to it). */
  ledgerPath: string;
  writable: string[];
  protected: ProtectedPath[];
  denied: string[];
  approvedProtected: string[];
  /** project-relative path → sha256 of locked test files. */
  lockedFiles?: Record<string, string>;
  /** If set, this stage may write only these globs. */
  stageWritable?: string[];
  readOnly?: boolean;
  commands: { allowed: string[]; deniedPatterns: string[] };
}

export interface Decision {
  allowed: boolean;
  rule: string;
  reason: string;
}

export function globToRegExp(glob: string): RegExp;
export function normalizePath(p: string): string;
export function firstMatch(path: string, globs: string[] | undefined): string | undefined;
export function toProjectPath(root: string, cwd: string | undefined, p: string): string | null;
export function checkPath(cfg: GuardConfig, relPath: string | null, op: "read" | "write"): Decision;
export function checkCommand(cfg: GuardConfig, command: string, cwd?: string): Decision;
export function pathArguments(rest: string): string[];
