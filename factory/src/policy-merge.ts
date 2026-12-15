import type { Policy } from "./config.js";

/**
 * The organization's baseline policy: what every project gets, whatever its
 * own policy file says. It ships with the engine (factory/baseline.policy.yaml),
 * is owned by whoever owns the factory, and changes through the engine's own
 * reviewed releases.
 *
 * A project policy can only TIGHTEN the baseline:
 *
 *   denied paths, protected paths, denied command patterns   union      (both apply)
 *   allowed commands                                          narrowed   (only what the org allows)
 *   models                                                    checked    (an unapproved model fails closed)
 *   loop limits, budgets                                      minimum    (the lower value wins)
 *
 * Writable paths, stage ownership and PII columns are the project's own
 * business: only the project knows its layout and its schema.
 */
export interface Baseline {
  version: number;
  paths?: { denied?: string[]; protected?: { path: string; reason: string }[] };
  commands?: { allowed?: string[]; deniedPatterns?: string[] };
  models?: { allowed?: string[] };
  loop?: Partial<Policy["loop"]>;
  budgets?: Partial<Omit<Policy["budgets"], "perStageUsd">> & { perStageUsd?: Record<string, number> };
}

export interface MergeResult {
  policy: Policy;
  /** Where the project asked for more than the org allows, and what it got instead. */
  adjustments: string[];
}

export function mergePolicy(baseline: Baseline, project: Policy): MergeResult {
  const adjustments: string[] = [];
  const p: Policy = structuredClone(project);

  p.paths.denied = union(baseline.paths?.denied, p.paths.denied);
  const protectedByPath = new Map<string, { path: string; reason: string }>();
  for (const r of [...(baseline.paths?.protected ?? []), ...p.paths.protected]) {
    const prev = protectedByPath.get(r.path);
    protectedByPath.set(r.path, prev && prev.reason !== r.reason ? { path: r.path, reason: `${prev.reason} ${r.reason}` } : r);
  }
  p.paths.protected = [...protectedByPath.values()];

  p.commands.deniedPatterns = union(baseline.commands?.deniedPatterns, p.commands.deniedPatterns);
  const orgAllowed = baseline.commands?.allowed;
  if (orgAllowed) {
    const kept = p.commands.allowed.filter((cmd) => orgAllowed.some((b) => cmd === b || cmd.startsWith(b + " ")));
    for (const cmd of p.commands.allowed.filter((x) => !kept.includes(x))) {
      adjustments.push(`commands.allowed: "${cmd}" is not in the org baseline, so it was dropped`);
    }
    p.commands.allowed = kept;
  }

  const orgModels = baseline.models?.allowed;
  if (orgModels) {
    for (const [stage, model] of Object.entries(p.models)) {
      if (!orgModels.includes(model)) {
        // No sensible substitute exists for a model choice, so refuse to run rather than guess.
        throw new Error(`Policy error: models.${stage} is "${model}", which the org baseline does not approve (${orgModels.join(", ")}).`);
      }
    }
  }

  for (const [key, ceiling] of Object.entries(baseline.loop ?? {}) as [keyof Policy["loop"], number][]) {
    p.loop[key] = capped(`loop.${key}`, p.loop[key], ceiling, adjustments);
  }
  const b = baseline.budgets ?? {};
  for (const key of ["perRunUsd", "perDeveloperDailyUsd", "warnAtFraction"] as const) {
    if (b[key] !== undefined) p.budgets[key] = capped(`budgets.${key}`, p.budgets[key], b[key]!, adjustments);
  }
  for (const [stage, ceiling] of Object.entries(b.perStageUsd ?? {})) {
    p.budgets.perStageUsd[stage] = capped(`budgets.perStageUsd.${stage}`, p.budgets.perStageUsd[stage], ceiling, adjustments);
  }

  return { policy: p, adjustments };
}

function union(a: string[] = [], b: string[] = []): string[] {
  return [...new Set([...a, ...b])];
}

/** The lower of the project's value and the org ceiling. A missing project value takes the ceiling. */
function capped(name: string, value: number | undefined, ceiling: number, adjustments: string[]): number {
  if (value === undefined) return ceiling;
  if (value > ceiling) {
    adjustments.push(`${name}: project asks for ${value}, org ceiling is ${ceiling}, using ${ceiling}`);
    return ceiling;
  }
  return value;
}
