import type { Ticket, TrackerAdapter } from "./types.js";

/**
 * Jira Cloud REST v3. Written against Atlassian's documented API; it is NOT
 * exercised by the demo (which uses the local tracker), so treat it as a
 * starting point and run it against a sandbox project first.
 *
 * Config: baseUrl, email, apiToken (from env), inReviewTransition.
 */
export class JiraTracker implements TrackerAdapter {
  readonly kind = "jira";
  constructor(private readonly cfg: { baseUrl: string; email: string; apiToken: string; inReviewTransition: string }) {
    if (!cfg.baseUrl || !cfg.apiToken) throw new Error("Jira tracker needs JIRA_BASE_URL, JIRA_EMAIL and JIRA_API_TOKEN.");
  }

  private async call(path: string, init: RequestInit = {}): Promise<any> {
    const auth = Buffer.from(`${this.cfg.email}:${this.cfg.apiToken}`).toString("base64");
    const res = await fetch(`${this.cfg.baseUrl.replace(/\/$/, "")}/rest/api/3${path}`, {
      ...init,
      headers: { Authorization: `Basic ${auth}`, Accept: "application/json", "Content-Type": "application/json" },
    });
    if (!res.ok) throw new Error(`Jira ${init.method ?? "GET"} ${path} → ${res.status}: ${await res.text()}`);
    return res.status === 204 ? undefined : res.json();
  }

  async list(): Promise<Ticket[]> {
    const jql = encodeURIComponent("assignee = currentUser() AND statusCategory != Done ORDER BY priority DESC");
    const r = await this.call(`/search/jql?jql=${jql}&fields=summary,description,issuetype,priority,status,assignee,labels`);
    return (r.issues ?? []).map((i: any) => this.toTicket(i));
  }

  async get(id: string): Promise<Ticket> {
    return this.toTicket(await this.call(`/issue/${id}?fields=summary,description,issuetype,priority,status,assignee,labels`));
  }

  async accept(id: string): Promise<void> {
    await this.transition(id, "In Progress");
  }

  async comment(id: string, markdown: string): Promise<void> {
    // ADF: one paragraph per markdown block. Good enough for a status note.
    const content = markdown.split(/\n{2,}/).map((block) => ({
      type: "paragraph",
      content: [{ type: "text", text: block }],
    }));
    await this.call(`/issue/${id}/comment`, {
      method: "POST",
      body: JSON.stringify({ body: { type: "doc", version: 1, content } }),
    });
  }

  async markInReview(id: string): Promise<void> {
    await this.transition(id, this.cfg.inReviewTransition);
  }

  private async transition(id: string, name: string): Promise<void> {
    const r = await this.call(`/issue/${id}/transitions`);
    const t = (r.transitions ?? []).find((x: any) => x.name.toLowerCase() === name.toLowerCase());
    if (!t) return; // workflow differs; leave status alone rather than guess
    await this.call(`/issue/${id}/transitions`, { method: "POST", body: JSON.stringify({ transition: { id: t.id } }) });
  }

  private toTicket(i: any): Ticket {
    return {
      id: i.key,
      title: i.fields.summary,
      type: String(i.fields.issuetype?.name ?? "feature").toLowerCase(),
      priority: i.fields.priority?.name,
      status: i.fields.status?.name,
      assignee: i.fields.assignee?.displayName,
      body: adfToText(i.fields.description),
      url: `${this.cfg.baseUrl}/browse/${i.key}`,
      labels: i.fields.labels ?? [],
    };
  }
}

function adfToText(node: any): string {
  if (!node) return "";
  if (typeof node.text === "string") return node.text;
  const inner = (node.content ?? []).map(adfToText).join("");
  return ["paragraph", "heading", "listItem"].includes(node.type) ? inner + "\n" : inner;
}
