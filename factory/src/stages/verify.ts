import { createServer } from "node:net";
import { existsSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { Ctx } from "../context.js";
import type { Run } from "../run.js";
import type { CheckResult } from "../adapters/toolchain/types.js";
import { banner, c, fail, info, ok } from "../util/term.js";

/**
 * Stage 5: full verification in the run's own environment, run by the
 * orchestrator (not by an agent): typecheck, the entire unit suite, and the
 * browser suite against a real server on the run's sanitized database.
 */
export async function verify(ctx: Ctx, run: Run): Promise<{ ok: boolean; failures: string[]; output: string }> {
  const s = run.state;
  const d = s.design!.doc!;
  banner("verify", "typecheck · full unit suite · browser (Playwright)");
  run.log("verify", "stage_start", {});
  const env = { DATABASE_URL: s.env!.databaseUrl, PORT: String(await freePort()) };

  const results: CheckResult[] = [];
  if (d.scope.schemaChanges) {
    const m = await ctx.toolchain.migrate(s.projectRoot, env);
    results.push(m);
    line(m);
  }
  const tc = await ctx.toolchain.typecheck(s.projectRoot);
  results.push(tc);
  line(tc);
  const ut = await ctx.toolchain.unit(s.projectRoot, run.path("unit-verify.json"));
  results.push(ut);
  line(ut);

  let e2e: CheckResult | undefined;
  if (existsSync(join(s.projectRoot, "e2e"))) {
    info(c.gray(`Starting app on :${env.PORT} against ${s.env!.resources.container} for browser tests${d.uiImpact ? "" : " (regression only)"}…`));
    e2e = await ctx.toolchain.e2e(s.projectRoot, env);
    results.push(e2e);
    line(e2e);
  }

  const failures = results.flatMap((r) => r.failures.map((f) => `${r.name}: ${f}`));
  const allOk = results.every((r) => r.ok);
  s.verify = {
    typecheck: tc.ok,
    unit: ut.ok,
    e2e: e2e ? e2e.ok : "skipped",
    summary: results.map((r) => `${r.ok ? "✓" : "✗"} ${r.name}${r.counts ? ` (${r.counts.passed}/${r.counts.total})` : ""}`).join(" · "),
  };
  run.save();
  writeFileSync(run.path("verify.md"), results.map((r) => `## ${r.name}: ${r.ok ? "pass" : "FAIL"}\n\n\`\`\`\n${r.output}\n\`\`\`\n`).join("\n"));
  run.log("verify", "stage_end", { ok: allOk, ...s.verify, failures });
  return { ok: allOk, failures, output: results.filter((r) => !r.ok).map((r) => r.output).join("\n") };
}

function line(r: CheckResult): void {
  const counts = r.counts ? ` ${c.gray(`${r.counts.passed}/${r.counts.total}`)}` : "";
  const t = c.gray(`${(r.durationMs / 1000).toFixed(1)}s`);
  if (r.ok) ok(`${r.name}${counts} ${t}`);
  else fail(`${r.name}${counts} ${t} · ${r.failures.slice(0, 3).join(" · ")}`);
}

function freePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const srv = createServer();
    srv.listen(0, "127.0.0.1", () => {
      const a = srv.address();
      const p = typeof a === "object" && a ? a.port : 0;
      srv.close(() => resolve(p));
    });
    srv.on("error", reject);
  });
}
