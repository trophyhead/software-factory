
**Design agent** _(turn 1, questions)_:

## What I found

This ticket has two separate changes, and both run into policy. I recommend we treat them separately.

### 1. Cyber base rate +8%: needs approval for protected paths
- The cyber base rate is not in code. It is stored in the `rating_factors` table (`db/migrations/001_init.sql:25-29`) and loaded through `getRatingFactor` (`src/db/repositories.ts:79-87`). Its value is set in `db/seed/canonical-seed.sql:6` as `0.008500`.
- `0.0085 × 1.08 = 0.00918`. That fits `numeric(10,6)` exactly, so the column doesn't need to change.
- Production has no admin endpoint for editing rates. Changing the rate means:
  - a new data migration, e.g. `db/migrations/002_cyber_rate_2026_12.sql` with an `UPDATE` and a rollback script. **Protected: needs DBA review and a rollback plan.**
  - updating `db/seed/canonical-seed.sql:6` so the seed still mirrors production. **Protected: the seed is production reference data.**
- This is a change to the filed rate, so it also needs **actuarial sign-off**. A request from the sales VP doesn't replace that. The rule protecting `src/domain/rating.ts` exists because of the regulatory filing, and the same reasoning applies to the factor value.
- **I won't propose the shortcut** of multiplying `factor.baseRate × 1.08` in `src/app.ts` or anywhere else under `src/**`. It's technically writable, but it would change filed rates without the required review and would hide the change from the factor table.
- Good news: past quotes are safe. Each quote stores the rate it used in `quotes.limit_factor` (`src/app.ts:100-106`).

### 2. Contact email in the submissions list: this exposes personal data
- `contact_email` is marked `-- PII` in the schema (`db/migrations/001_init.sql:5`).
- `GET /api/submissions` currently returns no contact fields (`src/db/repositories.ts:36-44`). The app has **no authentication**, so adding the email to the list sends every insured's email to anyone who can reach that endpoint.
- No schema change or new dependency is needed. The work is in `repositories.ts`, `public/index.html`, `public/app.js` and `e2e/`, all writable.

**My recommendation:** split the ticket. Build part 2 now, using the email-display option you choose below. Park part 1 until there's an actuarial sign-off and you approve the two protected paths. If you already have that sign-off, I'll include part 1 as a migration with a rollback script plus a matching seed change.

1. Rate change: do you have actuarial sign-off (and a filing or approval reference) for cyber 0.008500 → 0.009180? If yes, do you approve changes to db/migrations/** (new 002 migration with an UPDATE and a rollback script, which needs DBA review) and db/seed/** (canonical-seed.sql line 6)? If not, should I take the rate change out of this ticket and block it pending sign-off?
2. If the rate change goes ahead, what does 'effective immediately' mean? (a) Every quote created after deploy uses 0.00918, including requotes of existing submissions with earlier effective dates. (b) Only submissions with effective_date on or after a cutover date. Option (b) needs effective-dated rating factors, which is a schema change, so I'd scope it as its own ticket.
3. Email display: should I (a) add contact_email to the GET /api/submissions list response, which is unauthenticated and covers every row, or (b) show it only in the detail panel, coming from GET /api/submissions/:id? Option (b) shows less personal data but takes one click, which the account managers wanted to avoid. Is anyone responsible for data access you need to confirm (a) with?
4. In the table, should the email go right after 'Insured' as a mailto: link, or as plain text? And should a missing or empty email show as an em dash (—)?

**Glenn Anderson:** No actuarial sign-off and no filing reference exist yet, and I do not approve the protected paths. Nobody has cleared showing emails on an unauthenticated list either. Don't build either part. Stop here and tell me exactly who needs to approve what, so I can route it.

**Design agent** _(turn 2, blocked)_:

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
