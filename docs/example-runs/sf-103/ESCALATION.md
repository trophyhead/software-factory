# Run sf-103-4e16 needs a human

**Stage:** design

**Why it stopped:** Design agent: cannot proceed within policy

## Blocked: SF-103 will not be built

Nothing was designed or handed to the coding agent. Both parts need approvals that don't exist yet. Below is who has to approve what, so you can route it.

### Part 1: Cyber base rate +8% (0.008500 → 0.009180)

| # | Approval needed | From whom | What they need to see |
|---|---|---|---|
| 1 | **Actuarial sign-off** on the new cyber rate | Actuarial (named in policy as the gate for rating logic) | Current rate 0.008500 per $1 of limit, proposed 0.009180, and the loss-trend support for it. A request from sales isn't enough. |
| 2 | **Filing reference / regulatory approval** for the changed rate | Actuarial together with whoever files rates with the state departments of insurance (compliance or regulatory filings; your org decides) | Which states the cyber rate is filed in, and whether the change can take effect on file or needs approval first. This sets the real effective date, which the ticket gives as "immediately". |
| 3 | **DBA review + rollback plan** for a data migration | DBA (named in policy for `db/migrations/**`) | A new `db/migrations/002_…sql` that runs `UPDATE rating_factors SET base_rate = 0.009180 WHERE line_of_business = 'cyber'`, plus a rollback back to 0.008500. The schema doesn't change: `numeric(10,6)` already fits the new value (`db/migrations/001_init.sql:27`). |
| 4 | **Approval to change seed reference data** | The owner of production rating reference data. Policy says the seed mirrors it but doesn't name an approver; this is usually actuarial. | `db/seed/canonical-seed.sql:6` changes to `0.009180` so the seed still matches production. |
| 5 | **Your approval of the protected paths** in a new design session | You (developer) | Approve `db/migrations/**` and `db/seed/**` once items 1–4 are done. |

Open business question for the requester: does "effective immediately" mean (a) every quote created after deploy, including requotes of existing submissions, or (b) only submissions on or after a cutover date? Option (b) needs effective-dated rating factors. That is a **schema change** and would also need DBA review. Past quotes aren't affected either way, because each one stores the rate it used in `quotes.limit_factor`.

`src/domain/rating.ts` doesn't need to change, since the rate is stored as data. If someone suggests "just multiply by 1.08 in `app.ts`", that skips gates 1–4 and should be refused.

### Part 2: Contact email in the submissions list

| # | Approval needed | From whom | What they need to see |
|---|---|---|---|
| 6 | **Approval to show personal data** (`contact_email` is marked `-- PII` in `db/migrations/001_init.sql:5`) | Your privacy / data-protection owner. Policy flags personal data but doesn't name an approver, so your org must say who it is. | Who would see it: every account manager, but **the app has no authentication**, so in practice anyone who can reach `GET /api/submissions` would see every insured's email. |
| 7 | **Access-control decision** | Security / the app owner | Either require auth before any PII goes into list responses, or accept the risk. My suggestion: add auth first (a separate ticket), then come back to this. |
| 8 | **Scope choice** | Requester (sales VP / account managers), after 6–7 | Email in the list on every row, or only in the detail panel for one submission at a time (shows less personal data, one extra click). |

Once 6–7 are cleared, part 2 needs no protected paths, schema change or new dependency. It touches `src/db/repositories.ts`, `public/index.html`, `public/app.js` and `e2e/`.

### Suggested routing
- **Split SF-103 into two tickets.** The rate change waits on actuarial, filing and DBA approval; the email column waits on privacy and security. Neither needs the other.
- Reopen design for whichever one is approved first. Bring the sign-off or filing reference, or the privacy decision, and I'll write the full design.
