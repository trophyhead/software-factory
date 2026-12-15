import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { createServer } from "node:net";
import { join } from "node:path";
import { exec, mustExec } from "../../util/exec.js";
import type { EnvHandle, EnvironmentProvider, PiiRule, SnapshotInfo } from "./types.js";

interface DockerCfg {
  image: string;
  canonicalContainer: string;
  canonicalDatabase: string;
}

const PG_USER = "postgres";
const PG_PASS = "postgres"; // local, throwaway, bound to 127.0.0.1 only

/**
 * Local Docker provider.
 *
 *   canonical-db (long-lived, has PII)  ──clone+mask+verify──►  sanitized snapshot (.sql)
 *                                                                     │ restore
 *                                         per-run container  ◄────────┘  sf-run-<id>
 */
export class DockerEnvironment implements EnvironmentProvider {
  readonly kind = "docker";
  constructor(
    private readonly cfg: DockerCfg,
    private readonly factoryRoot: string,
  ) {}

  async initCanonical(load: (databaseUrl: string) => Promise<void>): Promise<void> {
    await mustExec("docker", ["compose", "up", "-d", "canonical-db"], { cwd: this.factoryRoot });
    await waitReady(this.cfg.canonicalContainer, this.cfg.canonicalDatabase);
    await load(`postgres://${PG_USER}:${PG_PASS}@127.0.0.1:55432/${this.cfg.canonicalDatabase}`);
  }

  async snapshot(pii: PiiRule[], outDir: string): Promise<SnapshotInfo> {
    const ct = this.cfg.canonicalContainer;
    const tmp = "sf_snapshot_tmp";
    const psql = (db: string, sql: string) =>
      mustExec("docker", ["exec", "-i", ct, "psql", "-U", PG_USER, "-d", db, "-v", "ON_ERROR_STOP=1", "-At"], { input: sql });

    await waitReady(ct, this.cfg.canonicalDatabase);
    await psql("postgres", `DROP DATABASE IF EXISTS ${tmp};`);
    // Postgres template clone: a byte-level copy, the local analogue of an Aurora fast clone.
    await psql("postgres", `CREATE DATABASE ${tmp} TEMPLATE ${this.cfg.canonicalDatabase};`);
    try {
      const updates = groupByTable(pii)
        .map(([table, rules]) => `UPDATE ${table} SET ${rules.map((r) => `${r.column} = ${r.mask}`).join(", ")};`)
        .join("\n");
      await psql(tmp, `BEGIN;\n${updates}\nCOMMIT;`);

      // Fail closed: every PII column must now equal its mask expression on every row.
      for (const r of pii) {
        const leaks = Number((await psql(tmp, `SELECT count(*) FROM ${r.table} WHERE ${r.column} IS DISTINCT FROM (${r.mask});`)).trim());
        if (leaks !== 0) throw new Error(`PII mask verification failed: ${r.table}.${r.column} has ${leaks} unmasked rows. No snapshot written.`);
      }

      const tables = (await psql(tmp, `SELECT tablename FROM pg_tables WHERE schemaname='public' ORDER BY 1;`)).trim().split(/\r?\n/).filter(Boolean);
      const rowCounts: Record<string, number> = {};
      for (const t of tables) rowCounts[t] = Number((await psql(tmp, `SELECT count(*) FROM ${t};`)).trim());

      const dump = await mustExec("docker", ["exec", ct, "pg_dump", "-U", PG_USER, "--no-owner", "--no-privileges", tmp]);
      mkdirSync(outDir, { recursive: true });
      const createdAt = new Date().toISOString();
      const id = `sanitized-${createdAt.replace(/[-:]/g, "").replace(/\..*/, "")}`;
      const path = join(outDir, `${id}.sql`);
      writeFileSync(path, dump);
      const info: SnapshotInfo = {
        id,
        path,
        createdAt,
        sha256: createHash("sha256").update(dump).digest("hex"),
        maskedColumns: pii.map((r) => `${r.table}.${r.column}`),
        rowCounts,
      };
      writeFileSync(join(outDir, `${id}.json`), JSON.stringify(info, null, 2));
      writeFileSync(join(outDir, "latest.json"), JSON.stringify(info, null, 2));
      return info;
    } finally {
      await exec("docker", ["exec", "-i", ct, "psql", "-U", PG_USER, "-d", "postgres", "-c", `DROP DATABASE IF EXISTS ${tmp};`]);
    }
  }

  async provision(runId: string, snapshot: SnapshotInfo): Promise<EnvHandle> {
    const name = `sf-run-${runId}`;
    const port = await freePort();
    await exec("docker", ["rm", "-f", name]);
    await mustExec("docker", [
      "run", "-d", "--name", name,
      "--label", `software-factory.run=${runId}`,
      "-e", `POSTGRES_USER=${PG_USER}`, "-e", `POSTGRES_PASSWORD=${PG_PASS}`, "-e", "POSTGRES_DB=app",
      "-p", `127.0.0.1:${port}:5432`,
      this.cfg.image,
    ]);
    await waitReady(name, "app");
    await mustExec("docker", ["exec", "-i", name, "psql", "-U", PG_USER, "-d", "app", "-v", "ON_ERROR_STOP=1", "-q"], {
      input: readFileSync(snapshot.path, "utf8"),
    });
    return {
      kind: this.kind,
      databaseUrl: `postgres://${PG_USER}:${PG_PASS}@127.0.0.1:${port}/app`,
      resources: { container: name, port: String(port) },
      snapshot,
      createdAt: new Date().toISOString(),
    };
  }

  async destroy(handle: EnvHandle): Promise<void> {
    if (handle.resources.container) await exec("docker", ["rm", "-f", handle.resources.container]);
  }
}

/** Ready = accepting TCP connections (the image's init phase listens on a socket only). */
async function waitReady(container: string, db: string, timeoutMs = 60_000): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const r = await exec("docker", ["exec", container, "pg_isready", "-h", "127.0.0.1", "-U", PG_USER, "-d", db]);
    if (r.code === 0) return;
    await new Promise((res) => setTimeout(res, 750));
  }
  throw new Error(`Postgres in ${container} not ready after ${timeoutMs / 1000}s`);
}

function freePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const srv = createServer();
    srv.listen(0, "127.0.0.1", () => {
      const addr = srv.address();
      const port = typeof addr === "object" && addr ? addr.port : 0;
      srv.close(() => resolve(port));
    });
    srv.on("error", reject);
  });
}

function groupByTable(rules: PiiRule[]): [string, PiiRule[]][] {
  const m = new Map<string, PiiRule[]>();
  for (const r of rules) m.set(r.table, [...(m.get(r.table) ?? []), r]);
  return [...m.entries()];
}
