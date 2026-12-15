import { defineConfig, devices } from "@playwright/test";

const port = process.env.PORT ?? "3100";

export default defineConfig({
  testDir: "e2e",
  reporter: [["list"], ["json", { outputFile: "test-results/results.json" }]],
  use: {
    baseURL: `http://localhost:${port}`,
    screenshot: "only-on-failure",
    trace: "retain-on-failure",
    video: "off",
  },
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"] } }],
  webServer: {
    command: "npx tsx src/server.ts",
    url: `http://localhost:${port}/api/health`,
    reuseExistingServer: false,
    env: { PORT: port, DATABASE_URL: process.env.DATABASE_URL ?? "" },
  },
});
