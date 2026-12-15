# Kestrel Ridge target app

Submission intake and quoting for specialty lines (cyber, professional liability, marine cargo,
excess casualty). Kestrel Ridge Specialty is a **fictional** carrier; all data is fake. This is a
small sample codebase for demos.

## Run
```
npm install
export DATABASE_URL=postgres://postgres:postgres@localhost:5432/postgres
npm run db:migrate && npm run db:seed
npm run dev          # http://localhost:3000
```

## Test
```
npm run typecheck
npm test                      # unit tests, no database
PORT=3100 npm run e2e         # needs a migrated, seeded database (run npx playwright install chromium once)
```
