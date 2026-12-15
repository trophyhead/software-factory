# Running environments on AWS

The demo runs on local Docker, so anyone can clone and run it without a cloud
account. `factory/src/adapters/environment/aws.ts` implements the same interface
as a **plan-only** provider: with `environment.kind: aws` it writes the exact
AWS CLI calls a run would make (`.factory/runs/<id>/aws-plan.sh`) and calls
nothing. Turning it live means replacing the plan with SDK calls; the shape
stays the same.

## Shape

```mermaid
flowchart LR
    subgraph PLAT["Platform-owned"]
      PROD[(Production DB)] -- nightly --> SAN[Sanitize job<br/>mask PII · verify · fail closed]
      SAN --> CAN[(Sanitized canonical<br/>Aurora cluster)]
    end
    subgraph RUNSG["Per run, tagged + TTL"]
      CAN -- copy-on-write clone<br/>seconds, ~free --> RUN[(Run cluster)]
      TASK[ECS Fargate task<br/>agent sandbox<br/>private subnet, no public IP] --> RUN
    end
    TASK -- egress allowlist only --> API[Model API]
    TASK -- push run branch --> GIT[Git host]
    SWEEP[TTL sweeper Lambda] -. deletes expired .-> RUN & TASK
```

## Why these choices

- **Aurora copy-on-write clones** are the cloud equivalent of the local Postgres
  `TEMPLATE` clone. A clone shares storage pages with its source until a page is
  written, so a per-run copy of a large database takes seconds and costs almost
  nothing until the run writes to it. It's what makes "a full database per
  developer per ticket" economically sane.
- **Sanitization moves upstream.** Locally, `factory snapshot` masks PII on
  demand. On AWS that becomes a scheduled job the platform team owns. Developers
  and agents only ever reach the sanitized cluster; there is no IAM path from a
  run to production data.
- **The agent runs inside the Fargate task,** not on a laptop. The task role can
  reach its own run cluster, the model API and the Git host, and nothing else.
  That makes isolation (layer 3 in [GUARDRAILS.md](GUARDRAILS.md)) a network
  boundary rather than a convention.
- **Everything is tagged** with `software-factory.run=<id>` and a TTL, so cost
  allocation and cleanup work even when a run is abandoned.

## Azure equivalent (for a Microsoft shop)

Container Apps Jobs or ACI in place of Fargate, a snapshot restore or database
copy in place of the Aurora clone, Managed Identity in place of the task role,
and the Azure DevOps tracker adapter (already in this repo) for work items. The
`EnvironmentProvider` interface doesn't change.
