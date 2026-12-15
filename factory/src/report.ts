import type { Run } from "./run.js";

const STAGES = ["design", "tests", "code", "review", "pr"] as const;

/** Deterministic facts, rendered by code (never by a model): costs, gates, checks, guard events. */
export function factoryRecord(run: Run): string {
  const s = run.state;
  const ev = run.events();
  const calls = ev.filter((e) => e.type === "agent_call");
  const denials = ev.filter((e) => e.type === "guard_denial");
  const gates = ev.filter((e) => e.type === "gate");
  const loops = ev.filter((e) => e.type === "loop");

  const rows = STAGES.map((st) => {
    const cs = calls.filter((e) => e.stage === st);
    if (!cs.length) return undefined;
    const cost = cs.reduce((a, e) => a + Number(e.costUsd ?? 0), 0);
    const tokIn = cs.reduce((a, e: any) => a + (e.tokens?.input ?? 0) + (e.tokens?.cacheRead ?? 0) + (e.tokens?.cacheWrite ?? 0), 0);
    const tokOut = cs.reduce((a, e: any) => a + (e.tokens?.output ?? 0), 0);
    const secs = cs.reduce((a, e) => a + Number(e.durationMs ?? 0), 0) / 1000;
    const models = [...new Set(cs.map((e) => String(e.model)))].join(", ");
    return `| ${st} | ${models} | ${cs.length} | ${fmtK(tokIn)} / ${fmtK(tokOut)} | ${secs.toFixed(0)}s | ${cost > 0 && cost < 0.01 ? "<$0.01" : `$${cost.toFixed(2)}`} |`;
  }).filter(Boolean);
  const total = calls.reduce((a, e) => a + Number(e.costUsd ?? 0), 0);

  const lines: string[] = [];
  lines.push(`## Factory record`, ``);
  lines.push(`| | |`, `|---|---|`);
  lines.push(`| Ticket | ${s.ticket.id}: ${s.ticket.title} |`);
  lines.push(`| Developer | ${s.developer} |`);
  lines.push(`| Run | \`${s.id}\` · branch \`${s.branch}\` |`);
  lines.push(`| Environment | ${s.env?.kind ?? "-"} · ${s.env?.resources.container ?? ""} · snapshot \`${s.env?.snapshot.id ?? "-"}\` (PII masked: ${s.env?.snapshot.maskedColumns.join(", ") ?? "-"}) |`);
  if (s.design?.approval) {
    const a = s.design.approval;
    lines.push(`| Design approval | ${a.by} · ${a.at.slice(0, 16).replace("T", " ")} UTC · ${a.mode} · sha256 \`${a.sha256.slice(0, 12)}\` |`);
    if (a.approvedProtected.length) lines.push(`| Protected paths approved | ${a.approvedProtected.map((p) => `\`${p}\``).join(", ")} |`);
  }
  lines.push(`| Design dialogue | ${s.design?.turns ?? 0} turn(s) |`);
  lines.push(`| Tests written first | ${Object.keys(s.tests?.lockedFiles ?? {}).map((f) => `\`${f}\``).join(", ") || "-"} · red confirmed: ${s.tests?.redConfirmed ? "yes" : "no"} |`);
  const revisions = 1 + ev.filter((e: any) => e.type === "info" && (e.reopened || e.restartedFrom)).length;
  lines.push(`| Code attempts | ${s.code?.iterations ?? 0}${revisions > 1 ? ` in build ${revisions} (${loops.length} across all builds)` : ""} |`);
  lines.push(`| Verification | ${s.verify?.summary ?? "-"} |`);
  if (s.review) {
    const counts = s.review.findings.reduce<Record<string, number>>((m, f) => ((m[f.severity] = (m[f.severity] ?? 0) + 1), m), {});
    lines.push(`| Independent review | ${s.review.verdict} · ${Object.entries(counts).map(([k, v]) => `${v} ${k}`).join(", ") || "no findings"} · fix rounds: ${s.review.fixRounds} |`);
  }
  lines.push(`| Guardrail events | ${denials.length} tool call(s) blocked by policy |`);
  lines.push(``);

  const escalations = ev.filter((e) => e.type === "escalation");
  if (loops.length) {
    // A design amendment or a test restart begins a new build; label attempts by build.
    let rev = 1;
    const rowsLoop: string[] = [];
    for (const e of ev as any[]) {
      if (e.type === "info" && (e.reopened || e.restartedFrom)) rev++;
      if (e.type !== "loop" || e.attempt === undefined) continue;
      rowsLoop.push(
        `| ${rev} | ${e.attempt} | ${e.typecheck ? "✓" : "✗"} | ${e.unit ? "✓" : "✗"} | ${(e.failures ?? []).length ? e.failures.slice(0, 3).map(esc).join("<br>") : "-"} |`,
      );
    }
    lines.push(`### Code loop`, ``, `| Build | Attempt | Typecheck | Unit | Failures |`, `|---|---|---|---|---|`, ...rowsLoop, ``);
  }
  if (escalations.length) {
    lines.push(`### Escalations`, ``, `| Stage | Reason |`, `|---|---|`);
    for (const e of escalations as any[]) lines.push(`| ${e.stage} | ${esc(String(e.reason))} |`);
    lines.push(``);
  }

  if (s.review?.findings.length) {
    lines.push(`### Review findings`, ``, `| Severity | Confidence | Finding | Location |`, `|---|---|---|---|`);
    for (const f of s.review.findings) {
      lines.push(`| ${f.severity} | ${f.confidence} | ${esc(f.title)} | \`${f.file}${f.line ? ":" + f.line : ""}\` |`);
    }
    lines.push(``);
  }

  if (denials.length) {
    lines.push(`### Guardrail events`, ``, `| Stage | Tool | Target | Rule |`, `|---|---|---|---|`);
    for (const d of denials as any[]) {
      lines.push(`| ${d.stage} | ${d.tool} | \`${esc(String(d.target ?? "")).slice(0, 70)}\` | ${d.rule} |`);
    }
    lines.push(``);
  }

  lines.push(`### Cost ledger`, ``, `| Stage | Model | Calls | Tokens in / out | Agent time | Cost (API list) |`, `|---|---|---|---|---|---|`);
  lines.push(...(rows as string[]));
  lines.push(`| **Total** | | ${calls.length} | | | **$${total.toFixed(2)}** |`, ``);
  lines.push(`<sub>Costs are API list-price equivalents reported by the harness. Human gates: ${gates.map((g: any) => `${g.gate}=${g.decision}`).join(", ") || "-"}.</sub>`);
  return lines.join("\n");
}

function fmtK(n: number): string {
  return n >= 1_000_000 ? `${(n / 1_000_000).toFixed(1)}M` : n >= 1000 ? `${(n / 1000).toFixed(0)}K` : String(n);
}

function esc(s: string): string {
  return s.replace(/\|/g, "\\|").replace(/\r?\n/g, " ");
}
