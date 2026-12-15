#!/usr/bin/env node
// guard.mjs — PreToolUse hook. The harness runs this before EVERY tool call an
// agent makes. It reads the tool call as JSON on stdin and the stage's
// resolved policy from the path in argv[2].
//
//   exit 0  → the call proceeds
//   exit 2  → the call is blocked; stderr is shown to the agent as the reason
//
// Fail-closed: any error in here blocks the call rather than allowing it,
// including failing to load the policy module (hence the dynamic import
// inside the try) and any tool this file doesn't know.

import { readFileSync, appendFileSync } from "node:fs";

const FILE_TOOLS = {
  Read: { key: "file_path", op: "read" },
  Edit: { key: "file_path", op: "write" },
  MultiEdit: { key: "file_path", op: "write" },
  Write: { key: "file_path", op: "write" },
  NotebookEdit: { key: "notebook_path", op: "write" },
  Glob: { key: "path", op: "read", dir: true },
  Grep: { key: "path", op: "read", dir: true },
};
// Harness tools that touch no file and run nothing: allowed.
// StructuredOutput is how --json-schema returns the stage's verdict.
const INERT = new Set(["StructuredOutput", "TodoWrite"]);
// Every other tool (shell variants, web, sub-agents, MCP tools, anything a
// future harness adds) is denied by default.

let core;

let input = "";
process.stdin.on("data", (d) => (input += d));
process.stdin.on("end", async () => {
  let cfg;
  try {
    core ??= await import("../src/policy-core.mjs");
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
  const { checkPath, checkCommand, toProjectPath } = core;
  if (tool === "Bash") {
    if (cfg.readOnly && !cfg.commands.allowed.length) {
      return { allowed: false, rule: "read-only-stage", reason: "This stage may not run commands." };
    }
    return checkCommand(cfg, args.command ?? "", call.cwd);
  }
  const spec = FILE_TOOLS[tool];
  if (!spec) {
    if (INERT.has(tool)) return { allowed: true, rule: "inert-tool", reason: "" };
    return { allowed: false, rule: "tool-denied", reason: `${tool} is not available to factory agents.` };
  }
  if ((tool === "Glob" || tool === "Grep") && /(^|[\\/])\.\.([\\/]|$)/.test(`${args.pattern ?? ""} ${args.glob ?? ""}`)) {
    return { allowed: false, rule: "outside-root", reason: "Search patterns may not climb out of the project root." };
  }
  // A file filter that names denied files ("**/*.pem", ".env") is refused like a direct read.
  if (tool === "Grep" && args.glob && !checkPath(cfg, String(args.glob).replace(/^\*\*\//, ""), "read").allowed) {
    return { allowed: false, rule: "denied", reason: `The file filter "${args.glob}" selects files no agent may read.` };
  }
  // A search with no path searches the agent's working directory.
  const target = args[spec.key] || (spec.dir ? "." : undefined);
  if (!target) return { allowed: false, rule: "no-path", reason: `${tool} needs a path.` };
  const rel = toProjectPath(cfg.root, call.cwd, target);
  const verdict = checkPath(cfg, rel, spec.op);
  if (!verdict.allowed || !spec.dir || rel === null) return verdict;
  // A search reads everything under its path: refuse a directory the policy denies as a whole.
  const inside = checkPath(cfg, rel === "." ? "__probe__" : `${rel}/__probe__`, "read");
  if (!inside.allowed) {
    return { allowed: false, rule: inside.rule, reason: `Searching "${rel}" would read denied files. ${inside.reason}` };
  }
  return verdict;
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
