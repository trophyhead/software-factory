import type { FactoryConfig } from "../../config.js";
import type { EnvironmentProvider } from "./types.js";
import { DockerEnvironment } from "./docker.js";
import { AwsEnvironment } from "./aws.js";

export function createEnvironment(cfg: FactoryConfig): EnvironmentProvider {
  switch (cfg.environment.kind) {
    case "docker":
      return new DockerEnvironment(cfg.environment.docker, cfg.root);
    case "aws":
      return new AwsEnvironment(cfg.environment.aws, cfg.root);
    default:
      throw new Error(`Unknown environment kind "${cfg.environment.kind}". Implement EnvironmentProvider and register it here.`);
  }
}
