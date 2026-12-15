# AGENTS.md

Conventions for AI agents working in this repo (Kestrel Ridge Specialty, a fictional carrier).

## Structure
- `src/domain/` pure business logic (money, rating, term). No I/O, no imports from `db/` or `app`.
- `src/db/` pg pool and repositories (all SQL lives here).
- `src/app.ts` Express app (`createApp()`); `src/server.ts` only calls `listen`.
- `public/` vanilla JS UI, no build step. `db/migrations/` ordered SQL; `db/seed/canonical-seed.sql`.
- `tests/unit/` vitest (no database). `e2e/` Playwright specs.

## Commands
- `npm run typecheck`, `npm test`, `npm run e2e` (needs `DATABASE_URL`, migrated and seeded)
- `npm run db:migrate`, `npm run db:seed`, `npm run dev`
- Env: `DATABASE_URL`, `PORT` (default 3000; e2e uses 3100).

## Rules
- Domain logic stays pure in `src/domain/` and gets unit tests in `tests/unit/`.
- All money math goes through `roundCents`.
- No new dependencies without approval.
- Parameterized SQL only; never interpolate values into queries.
- Never log PII (contact names, emails, phones, tax IDs).
- Tests live in `tests/unit/` or `e2e/`. Run typecheck and tests before finishing.
