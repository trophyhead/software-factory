/**
 * The seam to the agent harness. Everything model- or vendor-specific lives
 * behind this interface; the pipeline only knows "run this role, with these
 * tools, under this guard, within this budget, and give me back text, an
 * optional structured object, and what it cost".
 */
export interface AgentRequest {
  role: string;
  model: string;
  /** Working directory = the project root inside the run's worktree. */
  cwd: string;
  /** Role instructions, appended to the harness's own system prompt. */
  systemPrompt: string;
  prompt: string;
  /** Built-in tools this role may use at all, e.g. ["Read","Grep","Glob"]. */
  tools: string[];
  /** Bash command prefixes pre-approved at the permission layer (the guard re-checks). */
  allowedCommands?: string[];
  /** Absolute path to the stage's resolved GuardConfig JSON. */
  guardConfigPath: string;
  /** Hard spend ceiling for this call, USD at list price. */
  budgetUsd: number;
  resumeSessionId?: string;
  /** If set, the final answer must validate against this JSON Schema. */
  jsonSchema?: object;
  timeoutMs: number;
  /** Where to save the raw event stream (audit trail). */
  transcriptPath: string;
  /** Optional reasoning-effort hint. */
  effort?: "low" | "medium" | "high" | "xhigh" | "max";
}

export interface AgentResult {
  ok: boolean;
  sessionId?: string;
  text: string;
  structured?: any;
  costUsd: number;
  tokens: { input: number; output: number; cacheRead: number; cacheWrite: number };
  durationMs: number;
  turns: number;
  /** Tool calls the harness or guard refused. */
  denials: number;
  /** "budget" | "timeout" | "error" | undefined */
  stopReason?: string;
  error?: string;
}

export interface AgentRuntime {
  readonly kind: string;
  run(req: AgentRequest): Promise<AgentResult>;
}
