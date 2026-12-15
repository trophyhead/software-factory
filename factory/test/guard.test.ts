import { describe, expect, it } from "vitest";
import { spawnSync } from "node:child_process";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

// Runs the real hook the way the harness does: a tool call as JSON on stdin,
// the stage's resolved policy as argv[2]; exit 0 allows, exit 2 blocks.
const GUARD = resolve(__dirname, "../hooks/guard.mjs");
const dir = mkdtempSync(join(tmpdir(), "guard-"));
const root = join(dir, "target-app");
const cfgPath = join(dir, "guard.json");
writeFileSync(
  cfgPath,
  JSON.stringify({
    runId: "t", stage: "code", root, ledgerPath: join(dir, "ledger.jsonl"),
    writable: ["src/**", "tests/**"], protected: [], approvedProtected: [],
    denied: ["**/.env", "**/*.pem", "**/secrets/**"],
    commands: { allowed: ["npm test", "git diff"], deniedPatterns: [] },
  }),
);

function guard(tool_name: string, tool_input: Record<string, unknown>, cfg = cfgPath): number | null {
  return spawnSync(process.execPath, [GUARD, cfg], { input: JSON.stringify({ tool_name, tool_input, cwd: root }) }).status;
}

describe("guard.mjs (the PreToolUse hook)", () => {
  it("allows ordinary reads, writes and the harness's structured-output tool", () => {
    expect(guard("Read", { file_path: "src/a.ts" })).toBe(0);
    expect(guard("Write", { file_path: "src/a.ts", content: "" })).toBe(0);
    expect(guard("Grep", { pattern: "x", path: "src" })).toBe(0);
    expect(guard("Grep", { pattern: "x" })).toBe(0);
    expect(guard("StructuredOutput", { status: "done" })).toBe(0);
  });
  it("denies any tool it does not know: MCP tools, web, sub-agents, other shells", () => {
    for (const t of ["mcp__github__create_issue", "WebFetch", "Agent", "PowerShell", "SomeFutureTool"]) expect(guard(t, {}), t).toBe(2);
  });
  it("denies a search over a denied directory, or filtered to denied files", () => {
    expect(guard("Grep", { pattern: ".", path: "secrets" })).toBe(2);
    expect(guard("Grep", { pattern: ".", path: "config/secrets" })).toBe(2);
    expect(guard("Grep", { pattern: ".", glob: "*.pem" })).toBe(2);
    expect(guard("Grep", { pattern: ".", glob: "**/.env" })).toBe(2);
  });
  it("denies other spellings of a denied file on case-insensitive filesystems", () => {
    for (const p of [".ENV", ".env.", "certs/server.PEM", ".env::$DATA"]) expect(guard("Read", { file_path: p }), p).toBe(2);
  });
  it("fails closed when its policy can't be read or the input isn't JSON", () => {
    expect(guard("Read", { file_path: "src/a.ts" }, join(dir, "missing.json"))).toBe(2);
    expect(spawnSync(process.execPath, [GUARD, cfgPath], { input: "not json" }).status).toBe(2);
  });
});
