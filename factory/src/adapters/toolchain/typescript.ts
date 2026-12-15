import { existsSync, readFileSync, rmSync } from "node:fs";
import { sh, tail } from "../../util/exec.js";
import { checkEnv } from "../../util/env.js";
import type { CheckResult, Toolchain } from "./types.js";

interface TsCfg {
  install: string;
  typecheck: string;
  unit: string;
  e2e: string;
  migrate: string;
}

/** TypeScript: tsc for types, Vitest for units, Playwright for the UI. */
export class TypeScriptToolchain implements Toolchain {
  readonly kind = "typescript";
  constructor(private readonly cfg: TsCfg) {}

  async install(cwd: string): Promise<CheckResult> {
    const r = await sh(this.cfg.install, { cwd, env: checkEnv(), timeoutMs: 10 * 60_000 });
    return result("install", r.code === 0, [], r.stdout + r.stderr, r.durationMs);
  }

  async typecheck(cwd: string): Promise<CheckResult> {
    const r = await sh(this.cfg.typecheck, { cwd, env: checkEnv(), timeoutMs: 5 * 60_000 });
    const out = r.stdout + r.stderr;
    // "src/x.ts(12,5): error TS2322: ..." → "src/x.ts TS2322" (positions removed so
    // the signature survives unrelated edits that shift line numbers)
    const failures = [...out.matchAll(/^(.+?)\(\d+,\d+\): error (TS\d+)/gm)].map((m) => `${m[1]} ${m[2]}`);
    return result("typecheck", r.code === 0, failures, out, r.durationMs);
  }

  async unit(cwd: string, reportPath: string): Promise<CheckResult> {
    if (existsSync(reportPath)) rmSync(reportPath);
    const r = await sh(`${this.cfg.unit} -- --reporter=default --reporter=json --outputFile.json="${reportPath}"`, {
      cwd,
      env: checkEnv(),
      timeoutMs: 10 * 60_000,
    });
    const out = r.stdout + r.stderr;
    let failures: string[] = [];
    let counts: CheckResult["counts"];
    if (existsSync(reportPath)) {
      try {
        const rep = JSON.parse(readFileSync(reportPath, "utf8"));
        counts = { passed: rep.numPassedTests, failed: rep.numFailedTests, total: rep.numTotalTests };
        for (const file of rep.testResults ?? []) {
          if (file.status === "failed" && !(file.assertionResults ?? []).length) failures.push(`${relName(file.name)} (suite failed to load)`);
          for (const a of file.assertionResults ?? []) {
            if (a.status === "failed") failures.push(`${relName(file.name)} › ${a.fullName}`);
          }
        }
      } catch {
        /* fall back to exit code */
      }
    }
    if (r.code !== 0 && failures.length === 0) failures = ["unit run failed (no parseable report)"];
    return result("unit", r.code === 0, failures, out, r.durationMs, counts);
  }

  async e2e(cwd: string, env: Record<string, string>): Promise<CheckResult> {
    const r = await sh(this.cfg.e2e, { cwd, env: checkEnv({ ...env, CI: "1" }), timeoutMs: 10 * 60_000 });
    const out = r.stdout + r.stderr;
    const failures = [...out.matchAll(/^\s+\d+\) \[chromium\] › (.+)$/gm)].map((m) => m[1]!.trim());
    const passed = Number(/(\d+) passed/.exec(out)?.[1] ?? 0);
    const failed = Number(/(\d+) failed/.exec(out)?.[1] ?? 0);
    return result("e2e", r.code === 0, r.code === 0 ? [] : failures.length ? failures : ["e2e failed"], out, r.durationMs, {
      passed,
      failed,
      total: passed + failed,
    });
  }

  async migrate(cwd: string, env: Record<string, string>): Promise<CheckResult> {
    const r = await sh(this.cfg.migrate, { cwd, env: checkEnv(env), timeoutMs: 2 * 60_000 });
    return result("migrate", r.code === 0, [], r.stdout + r.stderr, r.durationMs);
  }

  isTestFile(path: string): boolean {
    return /\.(test|spec)\.[cm]?[jt]sx?$/.test(path);
  }

  /**
   * Compiler errors that mean "the thing under test doesn't exist yet": a
   * missing export, module, property, parameter or argument the design adds.
   */
  isPendingImplementation(failure: string): boolean {
    return / TS(2305|2307|2339|2353|2554|2345|2551|2724)$/.test(failure);
  }
}

function relName(p: string): string {
  const n = p.replace(/\\/g, "/");
  const i = n.search(/\/(tests|e2e|src)\//);
  return i >= 0 ? n.slice(i + 1) : n;
}

function result(
  name: string,
  ok: boolean,
  failures: string[],
  output: string,
  durationMs: number,
  counts?: CheckResult["counts"],
): CheckResult {
  return { name, ok, failures, output: tail(output, 80), durationMs, counts };
}

export function createToolchainFrom(cfg: { kind: string } & Record<string, any>): Toolchain {
  if (cfg.kind === "typescript") return new TypeScriptToolchain(cfg.typescript);
  throw new Error(`Unknown toolchain "${cfg.kind}". Implement Toolchain and register it here.`);
}
