import { mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { parse } from "yaml";
import { createCtx, type Ctx } from "./context.js";
import { Run } from "./run.js";
import { intake } from "./stages/intake.js";
import { advance, notifyEscalation } from "./pipeline.js";
import { approveGate, designTurn } from "./stages/design.js";
import { Asker } from "./util/ask.js";
import { factoryRecord } from "./report.js";
import { removeWorktree, resetWorktree } from "./git.js";
import { checkPath, type GuardConfig } from "./policy-core.mjs";
import { banner, c, fail, info, ok, usd } from "./util/term.js";

const HELP = `
${c.bold("software-factory")} — ticket → isolated env → design dialogue → tests-first code loop → independent review → PR

${c.bold("Setup")}
  canonical:init              Start the canonical DB (docker compose) and load it (schema + seed with fake PII)
  snapshot                    Clone canonical, mask PII, verify the mask, write a sanitized snapshot

${c.bold("Work")}
  tickets                     List tickets from the configured tracker
  start <ticket>              Accept a ticket and run the pipeline (stops at each human gate)
      --answers <file.yaml>   Scripted developer answers (recorded demos / CI); marked [scripted] in the ledger
      --until <status>        Stop when the run reaches a status (e.g. tests)
  resume <run> [--from design] Continue a paused or escalated run

${c.bold("Asynchronous design dialogue")}
  start <ticket> --until design      Provision only; hold the design conversation later
  reply <run> "<message>"            One turn with the design agent (first call: no message needed)
  approve <run> [--protected <p,…>]  HUMAN GATE 1 from the CLI; then: resume <run>

${c.bold("Inspect")}
  status [run]                All runs, or one run in detail
  report <run>                Factory record (costs, gates, checks, guard events) → run-report.md
  metrics                     Adoption metrics across all runs
  export <run> [--to <dir>]   Publish the run record (design, dialogue, PR, ledger, patch) with local paths scrubbed
  policy:check <path> [--stage code]  What the guard would decide for a path
  policy:show                 The effective policy: project policy merged onto the org baseline

${c.bold("Cleanup")}
  clean <run>                 Remove the run's container and worktree (the run record is kept)
`;

async function main(argv: string[]): Promise<void> {
  const [cmd, ...rest] = argv;
  const flags = parseFlags(rest);
  const pos = rest.filter((a, i) => !a.startsWith("--") && !(i > 0 && rest[i - 1]!.startsWith("--") && !isBoolFlag(rest[i - 1]!)));
  if (!cmd || cmd === "help" || cmd === "--help") return void console.log(HELP);

  const ctx = createCtx();
  if (flags.answers) {
    const doc = parse(readFileSync(String(flags.answers), "utf8"));
    ctx.script = { answers: (doc.answers ?? doc).map(String) };
  }

  switch (cmd) {
    case "tickets": {
      const ts = await ctx.tracker.list();
      for (const t of ts) console.log(`${c.bold(t.id.padEnd(8))} ${c.gray(t.type.padEnd(8))} ${t.status.padEnd(12)} ${t.title}`);
      if (!ts.length) info("No tickets.");
      return;
    }
    case "canonical:init": {
      banner("canonical", "production-shaped database (contains fake PII)");
      const target = join(ctx.cfg.root, ctx.cfg.target.repo, ctx.cfg.target.subdir);
      await ctx.env.initCanonical(async (databaseUrl) => {
        const m = await ctx.toolchain.migrate(target, { DATABASE_URL: databaseUrl });
        if (!m.ok) throw new Error(m.output);
        const { sh } = await import("./util/exec.js");
        const seed = await sh("npm run db:seed", { cwd: target, env: { ...process.env, DATABASE_URL: databaseUrl } });
        if (seed.code !== 0) throw new Error(seed.stdout + seed.stderr);
      });
      ok("Canonical database is up and loaded. Next: npm run factory -- snapshot");
      return;
    }
    case "snapshot": {
      banner("snapshot", "clone → mask PII → verify → dump");
      const snap = await ctx.env.snapshot(ctx.policy.data.pii, join(ctx.cfg.root, ".factory", "snapshots"));
      ok(`Masked ${snap.maskedColumns.join(", ")}`);
      ok(`Verified: zero unmasked values remain`);
      ok(`Snapshot ${c.bold(snap.id)} · ${Object.entries(snap.rowCounts).map(([t, n]) => `${t}=${n}`).join(" ")}`);
      return;
    }
    case "start": {
      const id = pos[0];
      if (!id) throw new Error("usage: start <ticket>");
      const run = await intake(ctx, id);
      await advance(ctx, run, { until: flags.until as string | undefined });
      return;
    }
    case "resume": {
      const run = Run.load(ctx.cfg.root, need(pos[0], "run id"));
      if (flags.from === "design") {
        // Amending the design invalidates everything built on it: rebuild from the base commit.
        await resetWorktree(run.state.worktree, run.state.baseCommit);
        const s = run.state;
        s.escalation = undefined;
        s.tests = s.code = s.verify = s.review = undefined;
        if (s.design) s.design.approval = s.design.doc = undefined;
        run.log("design", "info", { reopened: true, resetTo: s.baseCommit });
        run.setStatus("design");
        info(c.gray(`Worktree reset to ${s.baseCommit.slice(0, 8)}; previous attempts stay in the ledger.`));
        if (!pos[1] && !ctx.script) {
          info(c.magenta(`Tell the design agent what to change: npm run factory -- reply ${s.id} "..."`));
          return;
        }
      } else if (flags.from === "tests" || flags.from === "code") {
        // Keep the approved design; rebuild from the base commit (tests) or from the locked tests (code).
        const s = run.state;
        const to = flags.from === "tests" ? s.baseCommit : (s.tests?.commit ?? s.baseCommit);
        await resetWorktree(s.worktree, to);
        if (flags.from === "tests") s.tests = undefined;
        s.code = s.verify = s.review = undefined;
        s.escalation = undefined;
        run.log(String(flags.from), "info", { restartedFrom: flags.from, resetTo: to });
        run.setStatus(flags.from);
        info(c.gray(`Worktree reset to ${to.slice(0, 8)}; approved design kept; previous attempts stay in the ledger.`));
      } else if (flags.from) {
        // Gates can't be skipped by naming a later stage: a PR only comes from a clean review.
        if (!["design", "verify", "review"].includes(String(flags.from))) {
          throw new Error(`--from must be design, tests, code, verify or review (got "${flags.from}").`);
        }
        run.state.escalation = undefined;
        run.log(String(flags.from), "info", { restartedFrom: flags.from });
        run.setStatus(String(flags.from) as any);
      } else if (run.state.status === "escalated") {
        const stage = run.state.escalation?.stage ?? "code";
        if (stage === "environment") {
          throw new Error("This run stopped because the baseline wasn't green. Fix main, then start a new run.");
        }
        run.state.escalation = undefined;
        run.setStatus(stage as any);
      }
      await advance(ctx, run, { until: flags.until as string | undefined });
      return;
    }
    case "reply": {
      const run = Run.load(ctx.cfg.root, need(pos[0], "run id"));
      if (!["design", "awaiting-approval"].includes(run.state.status)) throw new Error(`Run is at "${run.state.status}", not design.`);
      run.setStatus("design");
      const turn = await designTurn(ctx, run, pos[1]);
      await notifyEscalation(ctx, run);
      if (turn?.status === "proposal" || turn?.status === "agreed") {
        info(c.magenta(`Proposal ready. Approve with: npm run factory -- approve ${run.state.id}` + (turn.design?.scope.protectedPathsRequested.length ? ` --protected ${turn.design.scope.protectedPathsRequested.map((p) => p.path).join(",")}` : "")));
      } else if (turn?.status === "blocked") {
        info(c.yellow(`Escalated: nothing will be built. Routing notes: ${run.path("ESCALATION.md")}`));
      } else if (turn) {
        info(c.magenta(`Answer with: npm run factory -- reply ${run.state.id} "..."`));
      }
      return;
    }
    case "approve": {
      const run = Run.load(ctx.cfg.root, need(pos[0], "run id"));
      const approved = String(flags.protected ?? "").split(",").map((x) => x.trim()).filter(Boolean);
      const requested = run.state.design?.pending?.scope.protectedPathsRequested ?? [];
      const answers = [...requested.map((r) => (approved.includes(r.path) ? r.path : "no")), "y"];
      if (await approveGate(ctx, run, new Asker(answers), "cli")) info(c.gray(`Next: npm run factory -- resume ${run.state.id}`));
      await notifyEscalation(ctx, run);
      return;
    }
    case "status":
      return status(ctx, pos[0]);
    case "report": {
      const run = Run.load(ctx.cfg.root, need(pos[0], "run id"));
      const md = `# Run report — ${run.state.id}\n\n${factoryRecord(run)}\n`;
      writeFileSync(run.path("run-report.md"), md);
      console.log(md);
      return;
    }
    case "metrics":
      return metrics(ctx);
    case "export": {
      // Publish a run's human-readable record (for docs, a wiki, an audit),
      // with machine-local paths scrubbed.
      const run = Run.load(ctx.cfg.root, need(pos[0], "run id"));
      const s = run.state;
      const out = String(flags.to ?? join(ctx.cfg.root, "docs", "example-runs", s.ticket.id.toLowerCase()));
      mkdirSync(out, { recursive: true });
      const scrub = (t: string) => {
        const variants = (p: string) => [p, p.replace(/\\/g, "/"), p.replace(/\\/g, "\\\\")];
        for (const p of variants(ctx.cfg.workspace.worktrees)) t = t.split(p).join("~/.software-factory/worktrees");
        for (const p of variants(ctx.cfg.root)) t = t.split(p).join("<repo>");
        for (const p of variants(homedir())) t = t.split(p).join("~");
        return t;
      };
      const files = readdirSync(run.dir).filter((f) => !(f === "ESCALATION.md" && s.status !== "escalated")).filter((f) =>
        /^(design-dialogue\.md|design\.md|ESCALATION.*\.md|PR\.md|ticket-comment\.md|review\.json|verify\.md|ledger\.jsonl)$/.test(f),
      );
      writeFileSync(run.path("run-report.md"), `# Run report — ${s.id}\n\n${factoryRecord(run)}\n`);
      files.push("run-report.md");
      for (const f of files) writeFileSync(join(out, f), scrub(readFileSync(run.path(f), "utf8")));
      if (s.tests?.commit || s.code?.commit) {
        const { exec } = await import("./util/exec.js");
        const d = await exec("git", ["diff", s.baseCommit, s.branch, "--", ctx.cfg.target.subdir], { cwd: join(ctx.cfg.root, ctx.cfg.target.repo) });
        if (d.code === 0 && d.stdout) writeFileSync(join(out, "change.patch"), d.stdout);
      }
      ok(`Exported ${files.length} file(s) to ${out}`);
      return;
    }
    case "policy:show": {
      const { sources, adjustments } = ctx.policySources;
      const p = ctx.policy;
      banner("policy", "effective rules = org baseline + project policy (strictest wins)");
      info(`org baseline   factory/baseline.policy.yaml  ${c.gray(sources.baseline)}`);
      info(`project        factory.policy.yaml           ${c.gray(sources.project)}`);
      info(`writable       ${p.paths.writable.join(", ")}`);
      info(`protected      ${p.paths.protected.map((r) => r.path).join(", ")}`);
      info(`denied         ${p.paths.denied.length} patterns (${p.paths.denied.slice(0, 4).join(", ")}, …)`);
      info(`commands       ${p.commands.allowed.join(", ")}`);
      info(`models         ${Object.entries(p.models).map(([k, v]) => `${k} ${v}`).join(" · ")}`);
      info(`budgets        ${usd(p.budgets.perRunUsd)}/run · ${usd(p.budgets.perDeveloperDailyUsd)}/developer/day`);
      if (adjustments.length) for (const a of adjustments) info(c.yellow(`! ${a}`));
      else ok("The project policy is within the org baseline; nothing was overridden.");
      return;
    }
    case "policy:check": {
      const p = need(pos[0], "path");
      const stage = String(flags.stage ?? "code");
      const cfg: GuardConfig = {
        runId: "-", stage, root: "/", ledgerPath: "",
        writable: ctx.policy.paths.writable, protected: ctx.policy.paths.protected, denied: ctx.policy.paths.denied,
        approvedProtected: [], commands: { allowed: ctx.policy.commands.allowed, deniedPatterns: ctx.policy.commands.deniedPatterns },
        ...(stage === "tests" ? { stageWritable: ctx.policy.paths.stageOwned.tests } : {}),
        ...(["design", "review", "pr"].includes(stage) ? { readOnly: true } : {}),
      };
      for (const op of ["read", "write"] as const) {
        const d = checkPath(cfg, p, op);
        console.log(`${op.padEnd(5)} ${d.allowed ? c.green("ALLOW") : c.red("DENY ")} ${c.gray(d.rule)} ${d.reason}`);
      }
      return;
    }
    case "clean": {
      const run = Run.load(ctx.cfg.root, need(pos[0], "run id"));
      if (run.state.env) await ctx.env.destroy(run.state.env);
      await removeWorktree(join(ctx.cfg.root, ctx.cfg.target.repo), run.state.worktree);
      run.log("cleanup", "info", { removed: ["container", "worktree"] });
      ok(`Removed container and worktree for ${run.state.id} (branch ${run.state.branch} kept)`);
      return;
    }
    default:
      fail(`Unknown command "${cmd}"`);
      console.log(HELP);
      process.exitCode = 1;
  }
}

function status(ctx: Ctx, id?: string): void {
  if (id) {
    const r = Run.load(ctx.cfg.root, id);
    console.log(JSON.stringify({ ...r.state, costUsd: r.costUsd() }, null, 2));
    return;
  }
  const runs = Run.list(ctx.cfg.root);
  if (!runs.length) return info("No runs yet. Try: npm run factory -- tickets");
  for (const r of runs) {
    const s = r.state;
    const col = s.status === "done" ? c.green : s.status === "escalated" ? c.yellow : c.cyan;
    console.log(`${c.bold(s.id.padEnd(16))} ${col(s.status.padEnd(18))} ${usd(r.costUsd()).padStart(7)}  ${s.ticket.id} ${s.ticket.title}`);
  }
}

/** The numbers a tech lead uses to tune the process and justify it. */
function metrics(ctx: Ctx): void {
  const runs = Run.list(ctx.cfg.root);
  if (!runs.length) return info("No runs yet.");
  const done = runs.filter((r) => r.state.status === "done");
  const esc = runs.filter((r) => r.state.status === "escalated");
  const all = runs.flatMap((r) => r.events());
  const denials = all.filter((e) => e.type === "guard_denial").length;
  const rejected = all.filter((e) => e.type === "gate" && e.gate === "design" && e.decision === "rejected").length;
  const findings = runs.flatMap((r) => r.state.review?.findings ?? []);
  const avg = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0);
  const rows: [string, string][] = [
    ["Runs", String(runs.length)],
    ["Completed → human review", `${done.length} (${pct(done.length, runs.length)})`],
    ["Escalated to a human", `${esc.length} (${pct(esc.length, runs.length)})${esc.length ? "  by stage: " + countBy(esc.map((r) => r.state.escalation?.stage ?? "?")) : ""}`],
    ["Escalation events (incl. recovered)", (() => { const e = all.filter((x) => x.type === "escalation" && x.reason !== "orchestrator error"); return e.length ? `${e.length}  by stage: ${countBy(e.map((x) => String(x.stage)))}` : "0"; })()],
    ["Design turns (avg)", avg(runs.map((r) => r.state.design?.turns ?? 0)).toFixed(1)],
    ["Designs rejected at gate", String(rejected)],
    ["Code attempts (avg, completed runs)", avg(done.map((r) => r.state.code?.iterations ?? 0)).toFixed(1)],
    ["First-attempt green (final build)", pct(done.filter((r) => (r.state.code?.iterations ?? 0) === 1).length, done.length)],
    ["Review findings", findings.length ? countBy(findings.map((f) => f.severity)) : "0"],
    ["Guardrail blocks", String(denials)],
    ["Cost per completed run (avg)", usd(avg(done.map((r) => r.costUsd())))],
    ["Total spend (API-equivalent)", usd(runs.reduce((a, r) => a + r.costUsd(), 0))],
  ];
  banner("metrics", `${runs.length} run(s)`);
  for (const [k, v] of rows) info(`${k.padEnd(38)} ${c.bold(v)}`);
}

function pct(n: number, d: number): string {
  return d ? `${Math.round((100 * n) / d)}%` : "-";
}
function countBy(xs: string[]): string {
  const m = xs.reduce<Record<string, number>>((a, x) => ((a[x] = (a[x] ?? 0) + 1), a), {});
  return Object.entries(m).map(([k, v]) => `${k} ${v}`).join(", ");
}
function need(v: string | undefined, what: string): string {
  if (!v) throw new Error(`missing ${what}`);
  return v;
}
function isBoolFlag(f: string): boolean {
  return ["--help"].includes(f);
}
function parseFlags(args: string[]): Record<string, string | boolean> {
  const out: Record<string, string | boolean> = {};
  for (let i = 0; i < args.length; i++) {
    const a = args[i]!;
    if (!a.startsWith("--")) continue;
    const next = args[i + 1];
    if (next && !next.startsWith("--") && !isBoolFlag(a)) {
      out[a.slice(2)] = next;
      i++;
    } else out[a.slice(2)] = true;
  }
  return out;
}

main(process.argv.slice(2)).catch((err) => {
  console.error(c.red(`\n✗ ${err?.message ?? err}`));
  process.exitCode = 1;
});
