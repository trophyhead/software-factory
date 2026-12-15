import { spawn } from "node:child_process";
import { createWriteStream, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { c } from "../../util/term.js";
import { agentEnv } from "../../util/env.js";
import type { AgentRequest, AgentResult, AgentRuntime } from "./types.js";

const GUARD = resolve(dirname(fileURLToPath(import.meta.url)), "../../../hooks/guard.mjs");

/**
 * Claude Code in headless mode (`claude -p`), one process per agent call.
 *
 * What each flag buys us:
 *   --output-format stream-json   live progress + a final result event with cost/usage
 *   --settings <file>             our PreToolUse guard hook, per stage
 *   --setting-sources project     ignore the developer's personal settings/hooks
 *   --tools / --allowedTools      the role's tool surface; nothing else exists
 *   --permission-prompts none     anything that would prompt is denied (no human in the loop here)
 *   --max-budget-usd              hard spend ceiling per call
 *   --json-schema                 validated structured output for machine-read stages
 *   --resume                      multi-turn design dialogue; code-loop continuity
 *   --append-system-prompt-file   role prompt (may embed a full diff) without command-line limits
 */
export class ClaudeCodeRuntime implements AgentRuntime {
  readonly kind = "claude-code";
  constructor(private readonly binary = "claude") {}

  async run(req: AgentRequest): Promise<AgentResult> {
    const settingsPath = join(dirname(req.guardConfigPath), `settings.${req.role}.json`);
    writeFileSync(
      settingsPath,
      JSON.stringify(
        {
          hooks: {
            PreToolUse: [
              { matcher: "*", hooks: [{ type: "command", command: `node "${GUARD}" "${req.guardConfigPath}"` }] },
            ],
          },
        },
        null,
        2,
      ),
    );

    // Role prompts can embed a whole diff; pass them as a file, never on the
    // command line (Windows caps a command line at 32K characters).
    const systemPath = join(dirname(req.guardConfigPath), `system.${req.role}.md`);
    writeFileSync(systemPath, req.systemPrompt);

    const allowed = [
      ...req.tools.filter((t) => t !== "Bash"),
      ...(req.allowedCommands ?? []).flatMap((cmd) => [`Bash(${cmd})`, `Bash(${cmd} *)`]),
    ];
    const args = [
      "-p",
      "--output-format", "stream-json",
      "--verbose",
      "--model", req.model,
      "--append-system-prompt-file", systemPath,
      "--tools", req.tools.length ? req.tools.join(",") : "",
      "--settings", settingsPath,
      "--setting-sources", "project",
      "--permission-mode", "acceptEdits",
      "--permission-prompts", "none",
      "--max-budget-usd", req.budgetUsd.toFixed(2),
    ];
    if (allowed.length) args.push("--allowedTools", allowed.join(","));
    if (req.resumeSessionId) args.push("--resume", req.resumeSessionId);
    if (req.jsonSchema) args.push("--json-schema", JSON.stringify(req.jsonSchema));
    if (req.effort) args.push("--effort", req.effort);

    return new Promise((resolvePromise) => {
      const started = Date.now();
      const transcript = createWriteStream(req.transcriptPath, { flags: "a" });
      const child = spawn(this.binary, args, { cwd: req.cwd, windowsHide: true, detached: process.platform !== "win32", env: agentEnv() });
      let buf = "";
      let final: any;
      let stderr = "";
      let timedOut = false;
      const timer = setTimeout(() => {
        timedOut = true;
        killTree(child.pid);
      }, req.timeoutMs);

      child.stdout.on("data", (d: Buffer) => {
        transcript.write(d);
        buf += d.toString();
        let nl: number;
        while ((nl = buf.indexOf("\n")) >= 0) {
          const line = buf.slice(0, nl).trim();
          buf = buf.slice(nl + 1);
          if (!line) continue;
          try {
            const ev = JSON.parse(line);
            if (ev.type === "result") final = ev;
            else narrate(ev);
          } catch {
            /* partial or non-JSON line; it is in the transcript regardless */
          }
        }
      });
      child.stderr.on("data", (d: Buffer) => (stderr += d.toString()));
      child.on("error", (err) => {
        clearTimeout(timer);
        transcript.end();
        resolvePromise(failed(started, `could not start ${this.binary}: ${err.message}`));
      });
      child.on("close", () => {
        clearTimeout(timer);
        transcript.end();
        if (!final) {
          resolvePromise(failed(started, timedOut ? "timeout" : stderr.trim() || "no result event", timedOut ? "timeout" : "error"));
          return;
        }
        const u = final.usage ?? {};
        const subtype = String(final.subtype ?? "");
        resolvePromise({
          ok: !final.is_error && subtype === "success",
          sessionId: final.session_id,
          text: typeof final.result === "string" ? final.result : "",
          structured: final.structured_output,
          costUsd: Number(final.total_cost_usd ?? 0),
          tokens: {
            input: Number(u.input_tokens ?? 0),
            output: Number(u.output_tokens ?? 0),
            cacheRead: Number(u.cache_read_input_tokens ?? 0),
            cacheWrite: Number(u.cache_creation_input_tokens ?? 0),
          },
          durationMs: Date.now() - started,
          turns: Number(final.num_turns ?? 0),
          denials: Array.isArray(final.permission_denials) ? final.permission_denials.length : 0,
          stopReason: timedOut ? "timeout" : /budget/i.test(subtype) ? "budget" : final.is_error ? "error" : undefined,
          error: final.is_error ? String(final.result ?? subtype) : undefined,
        });
      });
      child.stdin.end(req.prompt);
    });
  }
}

/** Re-exported: the allowlist lives in util/env.ts, shared with the toolchain checks. */
export { agentEnv };

/** On timeout, stop the agent and everything it started (test runners, servers), not just the top process. */
function killTree(pid: number | undefined): void {
  if (!pid) return;
  if (process.platform === "win32") {
    spawn("taskkill", ["/pid", String(pid), "/T", "/F"], { windowsHide: true, stdio: "ignore" });
  } else {
    try {
      process.kill(-pid, "SIGKILL"); // process group, when the child leads one
    } catch {
      try {
        process.kill(pid, "SIGKILL");
      } catch {
        /* already gone */
      }
    }
  }
}

function failed(started: number, error: string, stopReason = "error"): AgentResult {
  return {
    ok: false,
    text: "",
    costUsd: 0,
    tokens: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
    durationMs: Date.now() - started,
    turns: 0,
    denials: 0,
    stopReason,
    error,
  };
}

/** One dim line per tool call so the developer can watch the agent work. */
function narrate(ev: any): void {
  if (ev.type !== "assistant") return;
  for (const block of ev.message?.content ?? []) {
    if (block.type !== "tool_use") continue;
    const i = block.input ?? {};
    const target = i.file_path ?? i.path ?? i.pattern ?? i.command ?? "";
    const short = String(target).replace(/\\/g, "/").replace(/^.*?\/(src|tests|e2e|public|db)\//, "$1/");
    console.log(c.cyan("│   ") + c.gray(`⚙ ${block.name} ${short}`.slice(0, 110)));
  }
}
