import { readFileSync } from "node:fs";
import { join } from "node:path";
import { loadConfig, loadPolicyReport, type FactoryConfig, type Policy, type PolicyReport, type StageName } from "./config.js";
import { createTracker } from "./adapters/tracker/index.js";
import { createEnvironment } from "./adapters/environment/index.js";
import { createRuntime } from "./adapters/runtime/index.js";
import { createToolchainFrom } from "./adapters/toolchain/typescript.js";
import type { TrackerAdapter } from "./adapters/tracker/types.js";
import type { EnvironmentProvider } from "./adapters/environment/types.js";
import type { AgentRequest, AgentResult, AgentRuntime } from "./adapters/runtime/types.js";
import type { Toolchain } from "./adapters/toolchain/types.js";
import type { Run } from "./run.js";
import { c, info, usd, warn } from "./util/term.js";

/** Everything a stage needs, wired from config. Stages depend on interfaces only. */
export interface Ctx {
  cfg: FactoryConfig;
  /** The effective policy: project policy merged onto the org baseline. */
  policy: Policy;
  policySources: Omit<PolicyReport, "policy">;
  tracker: TrackerAdapter;
  env: EnvironmentProvider;
  runtime: AgentRuntime;
  toolchain: Toolchain;
  /** Scripted developer answers for non-interactive runs (CI, recorded demos). */
  script?: { answers: string[]; approveAs?: string };
}

export function createCtx(): Ctx {
  const cfg = loadConfig();
  const { policy, ...policySources } = loadPolicyReport(cfg.root);
  return {
    cfg,
    policy,
    policySources,
    tracker: createTracker(cfg),
    env: createEnvironment(cfg),
    runtime: createRuntime(cfg),
    toolchain: createToolchainFrom(cfg.toolchain),
  };
}

export function prompt(ctx: Ctx, name: string, vars: Record<string, string>): string {
  let text = readFileSync(join(ctx.cfg.root, "factory", "prompts", `${name}.md`), "utf8");
  for (const [k, v] of Object.entries(vars)) text = text.split(`{{${k}}}`).join(v);
  return text;
}

export class BudgetExceeded extends Error {}

/**
 * Every agent call goes through here: budget pre-check, the call, the ledger
 * entry. Stage and run ceilings come from factory.policy.yaml.
 */
export async function callAgent(
  ctx: Ctx,
  run: Run,
  stage: StageName,
  req: Omit<AgentRequest, "model" | "budgetUsd" | "timeoutMs" | "transcriptPath" | "cwd">,
): Promise<AgentResult> {
  const b = ctx.policy.budgets;
  const stageCap = b.perStageUsd[stage] ?? b.perRunUsd;
  const stageLeft = stageCap - run.costUsd(stage);
  const runLeft = b.perRunUsd - run.costUsd();
  const allowance = Math.min(stageLeft, runLeft);
  if (allowance <= 0.05) {
    run.log(stage, "budget", { exceeded: true, stageSpent: run.costUsd(stage), runSpent: run.costUsd() });
    throw new BudgetExceeded(
      `Budget exhausted for ${stage} (stage ${usd(run.costUsd(stage))}/${usd(stageCap)}, run ${usd(run.costUsd())}/${usd(b.perRunUsd)}).`,
    );
  }
  const model = ctx.policy.models[stage];
  const seq = run.events().filter((e) => e.type === "agent_call" && e.stage === stage).length + 1;
  const res = await ctx.runtime.run({
    ...req,
    cwd: run.state.projectRoot,
    model,
    budgetUsd: allowance,
    timeoutMs: ctx.policy.loop.stageTimeoutMinutes * 60_000,
    transcriptPath: run.path(`transcript.${stage}.${seq}.jsonl`),
  });
  run.log(stage, "agent_call", {
    role: req.role,
    model,
    ok: res.ok,
    costUsd: res.costUsd,
    tokens: res.tokens,
    durationMs: res.durationMs,
    turns: res.turns,
    denials: res.denials,
    stopReason: res.stopReason,
    error: res.error,
    sessionId: res.sessionId,
  });
  info(
    c.gray(
      `${req.role} · ${model} · ${res.turns} turns · ${(res.durationMs / 1000).toFixed(0)}s · ${usd(res.costUsd)}` +
        (res.denials ? ` · ${res.denials} tool call(s) blocked by policy` : ""),
    ),
  );
  if (run.costUsd() >= b.perRunUsd * b.warnAtFraction) {
    warn(`Run has used ${usd(run.costUsd())} of its ${usd(b.perRunUsd)} budget.`);
  }
  if (res.stopReason === "budget") throw new BudgetExceeded(`${stage} agent hit its spend ceiling (${usd(allowance)}).`);
  return res;
}
