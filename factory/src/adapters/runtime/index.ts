import type { FactoryConfig } from "../../config.js";
import type { AgentRuntime } from "./types.js";
import { ClaudeCodeRuntime } from "./claude-code.js";

export function createRuntime(cfg: FactoryConfig): AgentRuntime {
  switch (cfg.runtime.kind) {
    case "claude-code":
      return new ClaudeCodeRuntime(cfg.runtime["claude-code"]?.binary ?? "claude");
    default:
      throw new Error(
        `Unknown runtime "${cfg.runtime.kind}". Implement AgentRuntime (see docs/PORTABILITY.md) and register it here.`,
      );
  }
}
