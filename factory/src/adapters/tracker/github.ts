import { exec, mustExec } from "../../util/exec.js";
import type { Ticket, TrackerAdapter } from "./types.js";

/**
 * GitHub Issues via the `gh` CLI (already authenticated on most dev machines,
 * so there is no token handling here). Issue numbers are the ticket ids.
 */
export class GitHubTracker implements TrackerAdapter {
  readonly kind = "github";
  constructor(private readonly repo: string) {}

  private repoArgs(): string[] {
    return this.repo ? ["--repo", this.repo] : [];
  }

  async list(): Promise<Ticket[]> {
    const out = await mustExec("gh", [
      "issue", "list", ...this.repoArgs(), "--assignee", "@me", "--state", "open",
      "--json", "number,title,body,labels,state,url,assignees",
    ]);
    return (JSON.parse(out) as any[]).map(toTicket);
  }

  async get(id: string): Promise<Ticket> {
    const out = await mustExec("gh", [
      "issue", "view", id.replace(/^#/, ""), ...this.repoArgs(),
      "--json", "number,title,body,labels,state,url,assignees",
    ]);
    return toTicket(JSON.parse(out));
  }

  async accept(id: string): Promise<void> {
    await exec("gh", ["issue", "edit", id, ...this.repoArgs(), "--add-assignee", "@me", "--add-label", "in-progress"]);
  }

  async comment(id: string, markdown: string): Promise<void> {
    await mustExec("gh", ["issue", "comment", id, ...this.repoArgs(), "--body-file", "-"], { input: markdown });
  }

  async markInReview(id: string): Promise<void> {
    await exec("gh", ["issue", "edit", id, ...this.repoArgs(), "--remove-label", "in-progress", "--add-label", "in-review"]);
  }
}

function toTicket(i: any): Ticket {
  const labels: string[] = (i.labels ?? []).map((l: any) => l.name);
  return {
    id: String(i.number),
    title: i.title,
    type: labels.includes("bug") ? "bug" : "feature",
    status: i.state,
    assignee: i.assignees?.[0]?.login,
    body: i.body ?? "",
    url: i.url,
    labels,
  };
}
