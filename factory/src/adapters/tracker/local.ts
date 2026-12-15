import { readFileSync, writeFileSync, readdirSync, existsSync, appendFileSync } from "node:fs";
import { join } from "node:path";
import { parse, stringify } from "yaml";
import type { Ticket, TrackerAdapter } from "./types.js";

/**
 * Tickets as markdown files with YAML front matter (tickets/SF-101.md).
 * Zero external dependencies: the demo runs with no Jira/ADO account.
 * Comments are appended to tickets/SF-101.comments.md.
 */
export class LocalTracker implements TrackerAdapter {
  readonly kind = "local";
  constructor(private readonly dir: string) {}

  async list(): Promise<Ticket[]> {
    if (!existsSync(this.dir)) return [];
    return readdirSync(this.dir)
      .filter((f) => f.endsWith(".md") && !f.endsWith(".comments.md") && f !== "README.md")
      .map((f) => this.read(f.replace(/\.md$/, "")));
  }

  async get(id: string): Promise<Ticket> {
    return this.read(id);
  }

  async accept(id: string, developer: string): Promise<void> {
    this.update(id, { status: "In Progress", assignee: developer });
  }

  async comment(id: string, markdown: string): Promise<void> {
    const file = join(this.dir, `${id}.comments.md`);
    const stamp = new Date().toISOString();
    appendFileSync(file, `\n---\n\n### software-factory · ${stamp}\n\n${markdown.trim()}\n`);
  }

  async markInReview(id: string): Promise<void> {
    this.update(id, { status: "In Review" });
  }

  private file(id: string): string {
    const f = join(this.dir, `${id}.md`);
    if (!existsSync(f)) throw new Error(`Ticket ${id} not found in ${this.dir}`);
    return f;
  }

  private split(id: string): { meta: Record<string, any>; body: string } {
    const text = readFileSync(this.file(id), "utf8");
    const m = /^---\r?\n([\s\S]*?)\r?\n---\r?\n?([\s\S]*)$/.exec(text);
    if (!m) throw new Error(`Ticket ${id} has no front matter`);
    return { meta: parse(m[1]!) ?? {}, body: m[2]!.trim() };
  }

  private read(id: string): Ticket {
    const { meta, body } = this.split(id);
    return {
      id: String(meta.id ?? id),
      title: String(meta.title ?? ""),
      type: String(meta.type ?? "feature"),
      priority: meta.priority,
      status: String(meta.status ?? "To Do"),
      assignee: meta.assignee,
      labels: meta.labels ?? [],
      body,
    };
  }

  private update(id: string, patch: Record<string, unknown>): void {
    const { meta, body } = this.split(id);
    const next = { ...meta, ...patch };
    writeFileSync(this.file(id), `---\n${stringify(next).trim()}\n---\n\n${body}\n`);
  }
}
