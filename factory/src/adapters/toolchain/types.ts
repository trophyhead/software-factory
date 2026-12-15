export interface CheckResult {
  name: string;
  ok: boolean;
  /** Stable identifiers of what failed (test names, compiler error codes+files). */
  failures: string[];
  /** Human/agent-readable tail of the output. */
  output: string;
  durationMs: number;
  counts?: { passed: number; failed: number; total: number };
}

/**
 * The seam to the target's language toolchain. The orchestrator runs these
 * itself; it never trusts an agent's claim that "tests pass".
 */
export interface Toolchain {
  readonly kind: string;
  install(cwd: string): Promise<CheckResult>;
  typecheck(cwd: string): Promise<CheckResult>;
  unit(cwd: string, reportPath: string): Promise<CheckResult>;
  e2e(cwd: string, env: Record<string, string>): Promise<CheckResult>;
  migrate(cwd: string, env: Record<string, string>): Promise<CheckResult>;
  /** Files that count as tests, for locking and reporting. */
  isTestFile(path: string): boolean;
}
