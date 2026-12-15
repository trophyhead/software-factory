SF-102 is fixed in the code change for review (not yet merged or deployed).

What changed: the expiration date for a 12-month policy is now calculated as the same calendar date one year later. Before, the system added 365 days, which pulled the date back one day whenever the term crossed February 29.

What users will notice:
- Effective 2027-03-01 now expires 2028-03-01 (it was 2028-02-29).
- Effective 2028-02-28 now expires 2029-02-28 (it was 2029-02-27).
- Effective 2028-02-29 (leap day) now expires 2029-02-28. This term is 365 days, by design.
- Other dates are unchanged.

How to verify: after deployment, submit insured ID 4, Marine cargo, effective 2027-03-01, and confirm the result shows Expiration date 2028-03-01.

Watch for: policies already issued with an effective date between 2027-03-01 and 2028-02-28 may still show a one-day-early expiration. This fix does not correct existing records. A separate data correction is needed and will be handled by the DBA.

**Status:** ready for human review (branch `factory/SF-102-policy-expiration-date-is-one-day-early-`)
**Checks:** ✓ typecheck · ✓ unit (19/19) · ✓ e2e (2/2)
**Factory run:** `sf-102-dbad`
