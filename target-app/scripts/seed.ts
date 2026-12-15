import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import pg from "pg";

const file = fileURLToPath(new URL("../db/seed/canonical-seed.sql", import.meta.url));
const client = new pg.Client({ connectionString: process.env.DATABASE_URL });

await client.connect();
try {
  await client.query(await readFile(file, "utf8"));
  console.log("seed applied");
} finally {
  await client.end();
}
