import { join } from "node:path";
import type { FactoryConfig } from "../../config.js";
import type { TrackerAdapter } from "./types.js";
import { LocalTracker } from "./local.js";
import { GitHubTracker } from "./github.js";
import { JiraTracker } from "./jira.js";
import { AzureDevOpsTracker } from "./azure-devops.js";

export function createTracker(cfg: FactoryConfig): TrackerAdapter {
  const t = cfg.tracker;
  switch (t.kind) {
    case "local":
      return new LocalTracker(join(cfg.root, t.local?.dir ?? "tickets"));
    case "github":
      return new GitHubTracker(t.github?.repo ?? "");
    case "jira":
      return new JiraTracker(t.jira);
    case "azure-devops":
      return new AzureDevOpsTracker(t["azure-devops"]);
    default:
      throw new Error(`Unknown tracker kind "${t.kind}". Implement TrackerAdapter and register it here.`);
  }
}
