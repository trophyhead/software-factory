import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { EnvHandle, EnvironmentProvider, PiiRule, SnapshotInfo } from "./types.js";

interface AwsCfg {
  region: string;
  cluster: string;
  canonicalAuroraCluster: string;
  subnetIds: string[];
  securityGroupIds: string[];
}

/**
 * AWS provider — PLAN ONLY.
 *
 * Emits the exact AWS CLI calls that would create the run's environment, and
 * writes them to the run directory, without calling AWS. Making it live means
 * replacing `plan()` output with SDK calls; the shape of the environment does
 * not change. Design rationale: docs/AWS.md.
 *
 *   sanitized Aurora cluster ──copy-on-write clone (seconds, ~free)──► run cluster
 *   ECS Fargate task (agent sandbox, no public IP, egress via allowlist) ──► run cluster
 */
export class AwsEnvironment implements EnvironmentProvider {
  readonly kind = "aws";
  constructor(
    private readonly cfg: AwsCfg,
    private readonly factoryRoot: string,
  ) {}

  async initCanonical(): Promise<void> {
    throw new Error(
      "AWS canonical database is owned by the platform team (a nightly sanitized Aurora clone). See docs/AWS.md.",
    );
  }

  async snapshot(_pii: PiiRule[]): Promise<SnapshotInfo> {
    throw new Error("On AWS, sanitization runs as a scheduled job that maintains the sanitized Aurora cluster. See docs/AWS.md.");
  }

  plan(runId: string): string[] {
    const c = this.cfg;
    const runCluster = `sf-run-${runId}`;
    return [
      `# 1. Copy-on-write clone of the sanitized canonical cluster (no data copied up front)`,
      `aws rds restore-db-cluster-to-point-in-time --region ${c.region} \\`,
      `  --source-db-cluster-identifier ${c.canonicalAuroraCluster} \\`,
      `  --db-cluster-identifier ${runCluster} --restore-type copy-on-write --use-latest-restorable-time \\`,
      `  --tags Key=software-factory.run,Value=${runId} Key=ttl-hours,Value=72`,
      `aws rds create-db-instance --region ${c.region} --db-instance-identifier ${runCluster}-1 \\`,
      `  --db-cluster-identifier ${runCluster} --engine aurora-postgresql --db-instance-class db.serverless`,
      ``,
      `# 2. Agent sandbox: Fargate task, private subnets, no public IP`,
      `aws ecs run-task --region ${c.region} --cluster ${c.cluster} --launch-type FARGATE \\`,
      `  --task-definition software-factory-agent \\`,
      `  --network-configuration "awsvpcConfiguration={subnets=[${c.subnetIds.join(",")}],securityGroups=[${c.securityGroupIds.join(",")}],assignPublicIp=DISABLED}" \\`,
      `  --overrides '{"containerOverrides":[{"name":"agent","environment":[{"name":"FACTORY_RUN_ID","value":"${runId}"},{"name":"DB_CLUSTER","value":"${runCluster}"}]}]}' \\`,
      `  --tags key=software-factory.run,value=${runId}`,
      ``,
      `# 3. Teardown (also enforced by a TTL sweeper Lambda keyed on the ttl-hours tag)`,
      `aws ecs stop-task --cluster ${c.cluster} --task <task-arn>`,
      `aws rds delete-db-instance --db-instance-identifier ${runCluster}-1 --skip-final-snapshot`,
      `aws rds delete-db-cluster --db-cluster-identifier ${runCluster} --skip-final-snapshot`,
    ];
  }

  async provision(runId: string, snapshot: SnapshotInfo): Promise<EnvHandle> {
    const dir = join(this.factoryRoot, ".factory", "runs", runId);
    mkdirSync(dir, { recursive: true });
    const planPath = join(dir, "aws-plan.sh");
    writeFileSync(planPath, this.plan(runId).join("\n") + "\n");
    throw new Error(`AWS provider is plan-only. Wrote the provisioning plan to ${planPath}. Use environment.kind: docker to run the demo.`);
    // unreachable, kept for the interface shape:
    // return { kind: "aws", databaseUrl: "", resources: {}, snapshot, createdAt: new Date().toISOString() };
  }

  async destroy(): Promise<void> {}
}
