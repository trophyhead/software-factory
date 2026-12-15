/** What a run gets: an isolated database (and, on AWS, compute) of its own. */
export interface EnvHandle {
  kind: string;
  databaseUrl: string;
  /** Provider-specific identifiers (container name, task ARN, cluster id...). */
  resources: Record<string, string>;
  snapshot: SnapshotInfo;
  createdAt: string;
}

export interface SnapshotInfo {
  id: string;
  path: string;
  createdAt: string;
  sha256: string;
  maskedColumns: string[];
  rowCounts: Record<string, number>;
}

export interface PiiRule {
  table: string;
  column: string;
  /** SQL expression producing the masked value (may reference other columns). */
  mask: string;
}

/**
 * The seam to wherever ephemeral environments live. Docker locally; the AWS
 * provider emits the equivalent ECS/Aurora plan (see docs/AWS.md).
 */
export interface EnvironmentProvider {
  readonly kind: string;
  /** Bring up the canonical ("production-shaped") database and load it. */
  initCanonical(load: (databaseUrl: string) => Promise<void>): Promise<void>;
  /** Clone canonical, mask PII, verify the mask, dump. Fails closed. */
  snapshot(pii: PiiRule[], outDir: string): Promise<SnapshotInfo>;
  /** A fresh, isolated environment for one run, restored from a snapshot. */
  provision(runId: string, snapshot: SnapshotInfo): Promise<EnvHandle>;
  destroy(handle: EnvHandle): Promise<void>;
}
