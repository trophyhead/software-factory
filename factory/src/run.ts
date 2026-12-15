import { mkdirSync, readFileSync, writeFileSync, existsSync, readdirSync, appendFileSync } from "node:fs";
import { join } from "node:path";
import type { Ticket } from "./adapters/tracker/types.js";
import type { EnvHandle } from "./adapters/environment/types.js";
import type { StageName } from "./config.js";

export type RunStatus =
  | "intake"
  | "environment"
  | "design"
  | "awaiting-approval"
  | "tests"
  | "code"
  | "verify"
  | "review"
  | "pr"
  | "done"
  | "escalated"
  | "failed";

export interface DesignDoc {
  summary: string;
  approach: string;
  acceptanceCriteria: { id: string; statement: string; testType: "unit" | "e2e" }[];
  filesToChange: { path: string; change: string }[];
  scope: {
    writePaths: string[];
    protectedPathsRequested: { path: string; reason: string }[];
    newDependencies: string[];
    schemaChanges: boolean;
  };
  uiImpact: boolean;
  risks: string[];
  outOfScope: string[];
  refactoringSuggestions: string[];
  testPlan: string;
}

export interface RunState {
  id: string;
  ticket: Ticket;
  developer: string;
  createdAt: string;
  status: RunStatus;
  branch: string;
  worktree: string;
  projectRoot: string;
  baseCommit: string;
  env?: EnvHandle;
  design?: {
    sessionId?: string;
    turns: number;
    /** Latest proposal from the design agent, not yet approved. */
    pending?: DesignDoc;
    /** The approved design: the contract every later stage works against. */
    doc?: DesignDoc;
    approval?: { by: string; at: string; sha256: string; approvedProtected: string[]; mode: "interactive" | "scripted" | "cli" };
  };
  tests?: { lockedFiles: Record<string, string>; commit?: string; redConfirmed: boolean };
  code?: { iterations: number; sessionId?: string; commit?: string; concerns?: string[] };
  verify?: { typecheck: boolean; unit: boolean; e2e: boolean | "skipped"; summary: string };
  review?: { verdict: string; findings: ReviewFinding[]; fixRounds: number; reviewedCommit?: string; blocking?: number };
  pr?: { title: string; url?: string; bodyPath: string };
  escalation?: { stage: string; reason: string; detail: string; notified?: boolean };
}

export interface ReviewFinding {
  severity: "blocker" | "major" | "minor" | "nit";
  confidence: "high" | "medium" | "low";
  category: string;
  file: string;
  line?: number;
  title: string;
  detail: string;
  suggestedFix: string;
}

export interface LedgerEvent {
  ts: string;
  run: string;
  stage: string;
  type:
    | "stage_start"
    | "stage_end"
    | "agent_call"
    | "check"
    | "gate"
    | "guard_denial"
    | "diff_gate"
    | "budget"
    | "loop"
    | "escalation"
    | "tracker"
    | "info";
  [k: string]: unknown;
}

export class Run {
  constructor(
    readonly dir: string,
    public state: RunState,
  ) {}

  static runsDir(factoryRoot: string): string {
    return join(factoryRoot, ".factory", "runs");
  }

  static create(factoryRoot: string, state: RunState): Run {
    const dir = join(Run.runsDir(factoryRoot), state.id);
    mkdirSync(dir, { recursive: true });
    const run = new Run(dir, state);
    run.save();
    return run;
  }

  static load(factoryRoot: string, id: string): Run {
    const dir = join(Run.runsDir(factoryRoot), id);
    const file = join(dir, "state.json");
    if (!existsSync(file)) throw new Error(`No run "${id}". Try: factory status`);
    return new Run(dir, JSON.parse(readFileSync(file, "utf8")) as RunState);
  }

  static list(factoryRoot: string): Run[] {
    const root = Run.runsDir(factoryRoot);
    if (!existsSync(root)) return [];
    return readdirSync(root)
      .filter((d) => existsSync(join(root, d, "state.json")))
      .map((d) => Run.load(factoryRoot, d))
      .sort((a, b) => a.state.createdAt.localeCompare(b.state.createdAt));
  }

  get ledgerPath(): string {
    return join(this.dir, "ledger.jsonl");
  }

  path(...parts: string[]): string {
    return join(this.dir, ...parts);
  }

  save(): void {
    writeFileSync(join(this.dir, "state.json"), JSON.stringify(this.state, null, 2));
  }

  setStatus(status: RunStatus): void {
    this.state.status = status;
    this.save();
  }

  log(stage: string, type: LedgerEvent["type"], data: Record<string, unknown> = {}): void {
    const event: LedgerEvent = { ts: new Date().toISOString(), run: this.state.id, stage, type, ...data };
    appendFileSync(this.ledgerPath, JSON.stringify(event) + "\n");
  }

  events(): LedgerEvent[] {
    if (!existsSync(this.ledgerPath)) return [];
    return readFileSync(this.ledgerPath, "utf8")
      .split(/\r?\n/)
      .filter(Boolean)
      .map((l) => JSON.parse(l) as LedgerEvent);
  }

  costUsd(stage?: StageName | string): number {
    return this.events()
      .filter((e) => e.type === "agent_call" && (!stage || e.stage === stage))
      .reduce((sum, e) => sum + Number(e.costUsd ?? 0), 0);
  }

  escalate(stage: string, reason: string, detail: string): void {
    this.state.escalation = { stage, reason, detail };
    this.state.status = "escalated";
    this.log(stage, "escalation", { reason, detail });
    writeFileSync(
      join(this.dir, "ESCALATION.md"),
      `# Run ${this.state.id} needs a human\n\n**Stage:** ${stage}\n\n**Why it stopped:** ${reason}\n\n${detail}\n`,
    );
    this.save();
  }
}
