import type { Ticket, TrackerAdapter } from "./types.js";

/**
 * Azure DevOps Boards (work items) REST API 7.1. Written against Microsoft's
 * documented API; NOT exercised by the demo. Validate against a sandbox
 * project before relying on it.
 *
 * Config: orgUrl (https://dev.azure.com/org), project, pat (from env), inReviewState.
 */
export class AzureDevOpsTracker implements TrackerAdapter {
  readonly kind = "azure-devops";
  constructor(private readonly cfg: { orgUrl: string; project: string; pat: string; inReviewState: string }) {
    if (!cfg.orgUrl || !cfg.pat) throw new Error("Azure DevOps tracker needs AZDO_ORG_URL, AZDO_PROJECT and AZDO_PAT.");
  }

  private async call(path: string, init: RequestInit & { contentType?: string } = {}): Promise<any> {
    const auth = Buffer.from(`:${this.cfg.pat}`).toString("base64");
    const res = await fetch(`${this.cfg.orgUrl.replace(/\/$/, "")}/${this.cfg.project}/_apis${path}`, {
      ...init,
      headers: {
        Authorization: `Basic ${auth}`,
        Accept: "application/json",
        "Content-Type": init.contentType ?? "application/json",
      },
    });
    if (!res.ok) throw new Error(`ADO ${init.method ?? "GET"} ${path} → ${res.status}: ${await res.text()}`);
    return res.json();
  }

  async list(): Promise<Ticket[]> {
    const wiql = {
      query:
        "SELECT [System.Id] FROM WorkItems WHERE [System.AssignedTo] = @Me AND [System.State] <> 'Closed' ORDER BY [Microsoft.VSTS.Common.Priority]",
    };
    const r = await this.call(`/wit/wiql?api-version=7.1`, { method: "POST", body: JSON.stringify(wiql) });
    const ids: number[] = (r.workItems ?? []).slice(0, 50).map((w: any) => w.id);
    return Promise.all(ids.map((id) => this.get(String(id))));
  }

  async get(id: string): Promise<Ticket> {
    const w = await this.call(`/wit/workitems/${id}?api-version=7.1`);
    const f = w.fields;
    return {
      id: String(w.id),
      title: f["System.Title"],
      type: String(f["System.WorkItemType"]).toLowerCase() === "bug" ? "bug" : "feature",
      priority: String(f["Microsoft.VSTS.Common.Priority"] ?? ""),
      status: f["System.State"],
      assignee: f["System.AssignedTo"]?.displayName,
      body: stripHtml(f["System.Description"] ?? f["Microsoft.VSTS.TCM.ReproSteps"] ?? ""),
      url: w._links?.html?.href,
      labels: String(f["System.Tags"] ?? "").split(";").map((s) => s.trim()).filter(Boolean),
    };
  }

  async accept(id: string): Promise<void> {
    await this.setState(id, "Active");
  }

  async comment(id: string, markdown: string): Promise<void> {
    await this.call(`/wit/workItems/${id}/comments?format=markdown&api-version=7.1-preview.4`, {
      method: "POST",
      body: JSON.stringify({ text: markdown }),
    });
  }

  async markInReview(id: string): Promise<void> {
    await this.setState(id, this.cfg.inReviewState);
  }

  private async setState(id: string, state: string): Promise<void> {
    await this.call(`/wit/workitems/${id}?api-version=7.1`, {
      method: "PATCH",
      contentType: "application/json-patch+json",
      body: JSON.stringify([{ op: "add", path: "/fields/System.State", value: state }]),
    });
  }
}

function stripHtml(html: string): string {
  return html.replace(/<br\s*\/?>/gi, "\n").replace(/<\/p>/gi, "\n").replace(/<[^>]+>/g, "").trim();
}
