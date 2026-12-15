import { describe, expect, it } from "vitest";
import { agentEnv } from "../src/adapters/runtime/claude-code.js";

describe("agentEnv", () => {
  const dev = {
    PATH: "/usr/bin", HOME: "/home/dev", ANTHROPIC_API_KEY: "a", CLAUDE_CODE_EFFORT: "x",
    AWS_SECRET_ACCESS_KEY: "s", GH_TOKEN: "g", DATABASE_URL: "postgres://prod", NPM_TOKEN: "n",
  };
  it("passes what the OS and the harness need, and nothing else", () => {
    const env = agentEnv(dev);
    expect(env).toMatchObject({ PATH: "/usr/bin", HOME: "/home/dev", ANTHROPIC_API_KEY: "a", CLAUDE_CODE_EFFORT: "x" });
    for (const k of ["AWS_SECRET_ACCESS_KEY", "GH_TOKEN", "DATABASE_URL", "NPM_TOKEN"]) expect(env[k], k).toBeUndefined();
  });
  it("passes AWS credentials only when the harness runs on Bedrock", () => {
    expect(agentEnv({ ...dev, CLAUDE_CODE_USE_BEDROCK: "1" }).AWS_SECRET_ACCESS_KEY).toBe("s");
  });
});

describe("checkEnv (the orchestrator's checks, which run agent-written code)", () => {
  it("gets the OS variables and the run's own values, but no credentials at all", async () => {
    const { checkEnv } = await import("../src/util/env.js");
    const env = checkEnv({ DATABASE_URL: "postgres://run-db", CI: "1" }, {
      PATH: "/usr/bin", ANTHROPIC_API_KEY: "a", JIRA_API_TOKEN: "j", AZDO_PAT: "p", DATABASE_URL: "postgres://prod",
    });
    expect(env).toEqual({ PATH: "/usr/bin", DATABASE_URL: "postgres://run-db", CI: "1" });
  });
});
