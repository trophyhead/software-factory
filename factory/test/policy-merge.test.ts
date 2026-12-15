import { describe, expect, it } from "vitest";
import { mergePolicy, type Baseline } from "../src/policy-merge.js";
import type { Policy } from "../src/config.js";

const baseline: Baseline = {
  version: 1,
  paths: { denied: ["**/.env", "**/*.key"], protected: [{ path: "db/migrations/**", reason: "DBA review." }] },
  commands: { allowed: ["npm test", "git diff"], deniedPatterns: ["curl ", "git push"] },
  models: { allowed: ["opus", "sonnet", "haiku"] },
  loop: { maxCodeIterations: 6, noProgressRepeats: 3 },
  budgets: { perRunUsd: 25, perDeveloperDailyUsd: 100, perStageUsd: { code: 12 } },
};

const project = (over: Partial<Policy> = {}): Policy => ({
  version: 1,
  paths: { writable: ["src/**"], protected: [{ path: "src/rating.ts", reason: "Filed." }], denied: ["package-lock.json"], stageOwned: { tests: ["tests/**"] } },
  commands: { allowed: ["npm test", "git diff HEAD"], deniedPatterns: ["psql"] },
  data: { pii: [] },
  models: { design: "opus", tests: "sonnet", code: "sonnet", review: "opus", pr: "haiku" },
  loop: { maxCodeIterations: 4, noProgressRepeats: 2, maxReviewFixRounds: 1, maxDesignTurns: 12, stageTimeoutMinutes: 20 },
  budgets: { perStageUsd: { code: 8, design: 4 }, perRunUsd: 15, perDeveloperDailyUsd: 75, warnAtFraction: 0.8 },
  ...over,
});

describe("mergePolicy: a project can tighten the org baseline, never loosen it", () => {
  it("adds up denied paths, protected paths and denied command patterns", () => {
    const { policy } = mergePolicy(baseline, project());
    expect(policy.paths.denied).toEqual(expect.arrayContaining(["**/.env", "**/*.key", "package-lock.json"]));
    expect(policy.paths.protected.map((r) => r.path)).toEqual(expect.arrayContaining(["db/migrations/**", "src/rating.ts"]));
    expect(policy.commands.deniedPatterns).toEqual(expect.arrayContaining(["curl ", "git push", "psql"]));
  });
  it("keeps a project within the baseline unchanged, with nothing to report", () => {
    const { policy, adjustments } = mergePolicy(baseline, project());
    expect(adjustments).toEqual([]);
    expect(policy.budgets.perRunUsd).toBe(15);
    expect(policy.commands.allowed).toEqual(["npm test", "git diff HEAD"]); // narrower than "git diff" is fine
  });
  it("drops commands the org doesn't allow, and says so", () => {
    const { policy, adjustments } = mergePolicy(baseline, project({ commands: { allowed: ["npm test", "node -e"], deniedPatterns: [] } }));
    expect(policy.commands.allowed).toEqual(["npm test"]);
    expect(adjustments.join()).toMatch(/node -e/);
  });
  it("caps budgets and loop limits at the org ceiling", () => {
    const loose = project();
    loose.budgets.perRunUsd = 500;
    loose.budgets.perStageUsd.code = 40;
    loose.loop.maxCodeIterations = 50;
    const { policy, adjustments } = mergePolicy(baseline, loose);
    expect(policy.budgets.perRunUsd).toBe(25);
    expect(policy.budgets.perStageUsd.code).toBe(12);
    expect(policy.loop.maxCodeIterations).toBe(6);
    expect(adjustments).toHaveLength(3);
  });
  it("refuses to run with a model the org hasn't approved", () => {
    const p = project();
    p.models.code = "some-unreviewed-model";
    expect(() => mergePolicy(baseline, p)).toThrow(/not approve/);
  });
  it("can't remove a baseline denial by omitting it", () => {
    const p = project();
    p.paths.denied = [];
    expect(mergePolicy(baseline, p).policy.paths.denied).toEqual(expect.arrayContaining(["**/.env", "**/*.key"]));
  });
});
