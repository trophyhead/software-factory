/** A unit of work, normalized across Jira, Azure DevOps, GitHub Issues, etc. */
export interface Ticket {
  id: string;
  title: string;
  type: "feature" | "bug" | "chore" | string;
  priority?: string;
  status: string;
  assignee?: string;
  body: string;
  url?: string;
  labels?: string[];
}

/**
 * The seam to whatever system assigns work. Implementations must be safe to
 * call repeatedly (idempotent comments are the implementation's problem, not
 * the pipeline's).
 */
export interface TrackerAdapter {
  readonly kind: string;
  /** Tickets assignable to the current developer. */
  list(): Promise<Ticket[]>;
  get(id: string): Promise<Ticket>;
  /** Developer accepted the ticket: mark it in progress. */
  accept(id: string, developer: string): Promise<void>;
  /** Write a markdown comment back to the ticket. */
  comment(id: string, markdown: string): Promise<void>;
  /** Move to the "in review" state once a PR exists. */
  markInReview(id: string, prUrl?: string): Promise<void>;
}
