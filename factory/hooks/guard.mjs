#!/usr/bin/env node
// guard.mjs — PreToolUse hook. The harness runs this before EVERY tool call an
// agent makes. It reads the tool call as JSON on stdin and the stage's
// resolved policy from the path in argv[2].
//
//   exit 0  → the call proceeds
//   exit 2  → the call is blocked; stderr is shown to the agent as the reason
//
// Fail-closed: any error in here blocks the call rather than allowing it.

import { readFileSync, appendFileSync } from "node:fs";
import { checkPath, checkCommand, toProjectPath } from "../src/policy-core.mjs";

const FILE_TOOLS = {
  Read: { key: "file_path", op: "read" },
  Edit: { key: "file_path", op: "write" },
  MultiEdit: { key: "file_path", op: "write" },
  Write: { key: "file_path", op: "write" },
  NotebookEdit: { key: "notebook_path", op: "write" },
  Glob: { key: "path", op: "read" },
  Grep: { key: "path", op: "read" },
};
// Tools no factory agent is ever given. Listed so a misconfigured stage still fails closed.
const NEVER = new Set(["PowerShell", "WebFetch", "WebSearch", "Agent", "Task"]);

let input = "";
process.stdin.on("data", (d) => (input += d));
process.stdin.on("end", () => {
  let cfg;
  try {
    cfg = JSON.parse(readFileSync(process.argv[2], "utf8"));
    const call = JSON.parse(input);
    const decision = decide(cfg, call);
    if (decision.allowed) process.exit(0);
    record(cfg, call, decision);
    process.stderr.write(`BLOCKED by factory policy [${decision.rule}]: ${decision.reason}`);
    process.exit(2);
  } catch (err) {
    process.stderr.write(`BLOCKED: factory guard error (failing closed): ${err?.message ?? err}`);
    process.exit(2);
  }
});

function decide(cfg, call) {
  const tool = call.tool_name;
  const args = call.tool_input ?? {};
  if (NEVER.has(tool)) {
    return { allowed: false, rule: "tool-denied", reason: `${tool} is not available to factory agents.` };
  }
  if (tool === "Bash") {
    if (cfg.readOnly && !cfg.commands.allowed.length) {
      return { allowed: false, rule: "read-only-stage", reason: "This stage may not run commands." };
    }
    return checkCommand(cfg, args.command ?? "");
  }
  const spec = FILE_TOOLS[tool];
  if (!spec) return { allowed: true, rule: "non-file-tool", reason: "" };
  if ((tool === "Glob" || tool === "Grep") && /(^|[\\/])\.\.([\\/]|$)/.test(`${args.pattern ?? ""} ${args.glob ?? ""}`)) {
    return { allowed: false, rule: "outside-root", reason: "Search patterns may not climb out of the project root." };
  }
  const target = args[spec.key];
  if (!target) return { allowed: true, rule: "default-path", reason: "" };
  return checkPath(cfg, toProjectPath(cfg.root, call.cwd, target), spec.op);
}

function record(cfg, call, decision) {
  try {
    const event = {
      ts: new Date().toISOString(),
      run: cfg.runId,
      stage: cfg.stage,
      type: "guard_denial",
      tool: call.tool_name,
      target: call.tool_input?.file_path ?? call.tool_input?.command ?? call.tool_input?.path ?? null,
      rule: decision.rule,
      reason: decision.reason,
    };
    appendFileSync(cfg.ledgerPath, JSON.stringify(event) + "\n");
  } catch {
    /* the denial still stands even if the ledger write fails */
  }
}
