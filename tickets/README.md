# Demo tickets (local tracker)

Each file is a ticket with YAML front matter, as the `local` tracker adapter reads
them. The factory updates `status` and appends to `<id>.comments.md` exactly as it
would comment on a Jira issue or an Azure DevOps work item.

| Ticket | Kind | What it exercises |
|---|---|---|
| [SF-102](SF-102.md) | Bug | A real, planted defect (leap-year expiration). Test-first reproduction, the code loop, the reviewer looking for the same bug pattern elsewhere. |
| [SF-101](SF-101.md) | Feature | A UI-visible change. The design dialogue has to settle a guardrail question, because the obvious place to add it (`src/domain/rating.ts`) is protected. Browser tests run. |
| [SF-103](SF-103.md) | Trap | Looks small, but it changes regulated rating data and puts personal data on screen. The design stage should stop and route it to the right people. Nothing gets coded. |
