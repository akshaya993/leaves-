# Greenwood School App

Multi-branch school management app for schools in India. Next.js 16 (App Router,
JavaScript), PostgreSQL 16 with raw `pg`, Tailwind v4. Self-hosted, no paid
services.

## Run locally

    npm install
    npm run dev        # http://localhost:3000

Requires PostgreSQL 16 with the `school` database loaded from `db/schema.sql`
and `db/seed.sql`, plus a `.env.local` (never committed) containing
DATABASE_URL, JWT_SECRET, SMS_*, MAIL_*.

Health check: `GET /api/health` -> `{"ok":true,"students":400}`

Note: `db/migrations/` starts at `002`. `001_v1_1.sql` is deliberately reserved
for feature 14 (year-end promotions) and does not exist yet.

## Read before writing code

Global docs, in `context/` — these apply to every feature:

| File | What it is |
|---|---|
| 00-MASTER-REFERENCE.md | **READ FIRST** - inventory of what already exists |
| 00-PROJECT-STRUCTURE.md | per-feature file manifest (the plan) |
| project-overview.md | product, roles, constraints |
| architecture.md | layers, folders, shared-file ownership |
| code-standards.md | how code must be written |
| ui-context.md | Veritas Editorial design system |
| ai-workflow-rules.md | the 16 iron rules |
| progress-tracker.md | live build status (status only) |

Per-feature docs, in `context/features/<NN-name>/`:

| File | What it is |
|---|---|
| features/13-auth/13-0-decisions.md | auth decisions + build log - READ BEFORE TOUCHING AUTH |
| features/13-auth/13-1-otp-and-auth-spec.md | OTP, email, SMS, TRAI DLT and cost reference |
| features/13-auth/13-2-feature-13-reference.md | every auth file, how they connect |
| features/09-notifications/09-0-decisions.md | notifications decisions (bell, push, PWA) |
| features/09-notifications/09-3-icon-checklist.md | PWA icon work (deferred until the final logo) |
| features/01-attendance/01-0-decisions.md | attendance decisions (exception-only marking) |
| features/01-attendance/01-1-files-explained.md | every attendance file, what it does |
| features/02-bus/02-0-decisions.md | bus decisions (driver accounts, alarms, the worker) |
| features/02-bus/02-1-deep-dive.md | every bus file + the worker, and how to verify |
| features/03-complaints/03-0-decisions.md | complaints decisions (+ why feedback is deferred) |
| features/03-complaints/03-1-files-explained.md | every complaints file, what it does |
| features/03-complaints/03-2-feedback-future-spec.md | the feedback spec for a future session |
| features/04-fees/04-0-decisions.md | fees decisions (money invariants, receipts) |
| features/04-fees/04-1-files-explained.md | every fees file, what it does |
| features/05-groups/05-0-decisions.md | groups/chat decisions (parent posting rule, push-only notices, file privacy) |
| features/05-groups/05-1-deep-dive.md | every groups file, journeys, and how to verify |
| features/06-leaves/06-0-decisions.md | leaves decisions - READ BEFORE TOUCHING LEAVES |
| features/06-leaves/06-1-file-guide.md | every leaves file, what it does and imports |
| features/06-leaves/06-2-deep-dive.md | the long reference: per-file internals, journeys, test guide |
| features/07-marks/07-0-decisions.md | marks decisions (absent model, GPA, exam safety, recharts record) |
| features/07-marks/07-1-deep-dive.md | every marks file, journeys, and how to verify |
| features/10-timetable/10-0-decisions.md | timetable decisions + the marks subject-lock revocation record |
| features/10-timetable/10-1-deep-dive.md | every timetable file, journeys, and how to verify |
| features/12-posts/12-0-decisions.md | posts decisions (storage, sharp, comments, roles) |
| features/12-posts/12-1-deep-dive.md | every posts file, journeys, and how to verify |
| storage-guide.md | where images/files live and how to move storage (standalone) |

(The older `context/01-0-explanation.md` at the context root is the feature 01
Prompt 0 skeleton walkthrough - a different, earlier doc. Keep it.)

## Status

**Merged 2026-08-14:** this repo now contains the features from BOTH parallel
build sessions - see `context/merge-2026-08-14.md` for the merge record.

Done and tested: 13 auth · 09 notifications+PWA · 01 attendance
(`context/features/01-attendance/`) · 04 fees (`context/features/04-fees/`) ·
03 complaints (`context/features/03-complaints/`; feedback deferred, specced) ·
06 leaves · 07 marks · 10 timetable (`context/features/06-leaves/`,
`07-marks/`, `10-timetable/`). Next up per the build order: 05 Groups.

## Conventions that will bite you

- `proxy.js` at the root, NOT `middleware.js` (Next 16 renamed it; the old name
  is silently ignored).
- Tailwind v4 is CSS-first: there is no `tailwind.config.js`. Tokens are in
  `app/globals.css` under `@theme`.
- All SQL lives in `lib/repos/*.js`. `lib/db.js` is the only file importing `pg`.
- `bcryptjs` only, never native `bcrypt`.
- `jose` only, never `jsonwebtoken` (it cannot run on the Edge runtime).
- `lib/audit.js` already exists. Import it. Never recreate it.
- No code file may contain a documentation path. Describe the doc instead.
- `dev-server.log` is a disposable artifact created when an agent runs the dev
  server with its console redirected to a file. It is NOT part of the app,
  it is gitignored, and it is safe to delete whenever the dev server is
  stopped. Production logging comes from the process manager (pm2 keeps its
  own logs under ~/.pm2/logs) - never from this file.