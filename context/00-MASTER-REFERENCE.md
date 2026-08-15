# Greenwood School App — MASTER REFERENCE

At the start of EVERY session, read (or re-read) in this order:
  1. 00-MASTER-REFERENCE.md  <- what ALREADY EXISTS. Read this first, always.
  2. project-overview.md, architecture.md, code-standards.md, ui-context.md
  3. this file, progress-tracker.md
  4. 00-PROJECT-STRUCTURE.md for the feature's file manifest
  5. 13-0-decisions.md if the task touches auth, sessions, passwords or OTP
Then read the DB CONTRACT of the feature being built. Only then write code.

**What this file is:** the inventory of everything that exists in this project
right now, what each file does, why it exists, and which file to import instead of
writing a new one.

**Last verified:** 2026-08-05 against branch `all-features-in-13-are-done-with-testing`
(commit `b228514c`) of `akshaya993/school-app-branches`.
**Updated 2026-08-13:** features 09 (notifications/PWA) and 01 (attendance) are
now DONE. Their file-by-file details live in `context/features/09-notifications/`
and `context/features/01-attendance/`; key additions are folded into the tables
below, but the section-4 tree still predates them. When the tree and the feature
folders disagree, the feature folders win.

**Updated 2026-08-14:** features 04 (fees) and 03 (complaints) DONE, and the
three session features were RESTRUCTURED to feature-first page URLs
(`app/<feature>/<role>/`, matching the leaves/marks reference repo). Pages moved;
APIs (`/api/<feature>/...`), components, lib files, context folders, and the
database did not move. proxy.js gates both URL generations.

**MERGED 2026-08-14:** features 06 (leaves), 07 (marks) and 10 (timetable) came
in from the parallel `leaves-` session. The merge record - what was identical,
what came verbatim, what was hand-combined, and the test evidence - is
`context/merge-2026-08-14.md`. New shared export: `listAdminProfileIds` is an
alias of `listAdminIdsByBranch` in authRepo (both sessions invented it).

**How this differs from the other context files**

| File | Answers |
|---|---|
| `project-overview.md` | What are we building and for whom? |
| `architecture.md` | How are the layers arranged? |
| `code-standards.md` | How must code be written? |
| `ui-context.md` | What must it look like? |
| `ai-workflow-rules.md` | How must the AI behave? |
| `00-PROJECT-STRUCTURE.md` | **The plan** — what all 14 features will build |
| **`00-MASTER-REFERENCE.md` (this)** | **The inventory** — what exists TODAY and what to reuse |
| `progress-tracker.md` | What is done? |
| `13-*.md` | Deep dive on authentication |

---

# 1. START HERE — for a new AI chat

Read in this order, then confirm understanding before writing code:

1. `project-overview.md` — the product
2. **this file** — what already exists
3. `code-standards.md` + `ui-context.md` — how to write and style
4. `ai-workflow-rules.md` — the 16 iron rules
5. `13-0-decisions.md` — **mandatory if you touch anything auth-related**
6. The feature prompt file you were given

**Before creating ANY file, run the checklist in section 10 of this document.**
The single biggest risk in a per-feature-chat workflow is a new chat writing a
second copy of something that already works.

---

# 2. The product in one screen

A multi-branch school management app for schools in India. One school today
("Greenwood High School - Main Branch", MG Road, Hyderabad, Telangana 500081),
built multi-branch from day one because `branch_id` is on every table.

- **Four roles:** `admin`, `teacher`, `parent`, `bus`. There is no "student login" —
  parents act for students.
- **Login identity is a 10-digit phone number**, not an email.
- **Current scale (seed data):** 1 branch · 1 admin · 20 teachers · 400 parents ·
  2 bus accounts · 400 students · 16 classes · 6 subjects · academic year `2026-27`.
- **Money is INR**, formatted `Rs 12,500.00`. **Dates are IST**, formatted
  `26 Jul 2026`.
- **Hard constraints:** 100% open-source, self-hosted on our own VPS with our own
  PostgreSQL. **No** Prisma, Supabase, Firebase, Clerk, next-auth or Auth0. No
  paid SaaS. JavaScript only, never TypeScript. India-only for v1.

The reasons behind those constraints: predictable cost for a school budget, no
vendor able to raise prices on data we own, and a codebase a small team can read.

---

# 3. The stack

| Layer | Choice | Version | Why this and not the alternative |
|---|---|---|---|
| Framework | **Next.js App Router** | `16.2.12` | One project serves pages and APIs. Server components mean less JavaScript shipped to cheap Android phones. |
| Language | **JavaScript** | ES modules | A deliberate call: a beginner-friendly codebase. No build-time type layer. |
| UI library | **React** | `19.2.4` | Comes with Next. |
| Styling | **Tailwind CSS v4** | `^4` | v4 is **CSS-first**: there is **no `tailwind.config.js`** and you must not create one. Tokens live in `app/globals.css` under `@theme`. |
| Database | **PostgreSQL** | 16 | Real relational integrity, JSONB where needed, free. |
| DB driver | **`pg`** (raw SQL) | `^8.22.0` | No ORM. SQL is visible, tunable, and nothing hides an N+1 query. |
| Password hashing | **`bcryptjs`** | `^3.0.3` | Pure JS. Native `bcrypt` needs a C++ compiler and breaks on Windows and on Node upgrades. **Never install `bcrypt`.** "bcrypt.js" with a dot is not a real package. |
| Tokens | **`jose`** | `^6.2.4` | Signs/verifies JWTs and, crucially, **works in the Edge runtime** where `proxy.js` lives. |
| Email | **`nodemailer`** | latest | MIT-licensed, free, works with any SMTP. Used for OTP delivery. |
| Linting | **ESLint** + `eslint-config-next` | `^9` / `16.2.12` | |
| Dev/build | **Turbopack** (Next default) | — | Fast, but caches its route table — see section 9. |

**Node v22.20.0. PostgreSQL at `C:\Program Files\PostgreSQL\16\bin\psql.exe`.
Project root `C:\projects\school-app`. New PowerShell windows open in
`C:\Users\<you>` — always `cd C:\projects\school-app` first.**

Adding any new npm package requires asking first. Current runtime dependencies are
exactly: `bcryptjs`, `jose`, `next`, `nodemailer`, `pdfkit` (added by feature 03
for receipt PDFs - requires `serverExternalPackages` in next.config.mjs), `pg`,
`react`, `react-dom`, `web-push` (added by feature 09, from the approved list).

⚠️ `npm audit` reports **4 high-severity advisories** in transitive dev
dependencies. **Do not run `npm audit fix --force`** — it would upgrade Next.js
itself and break the build. Revisit before production.

---

# 4. The complete file tree (verified)
C:projectsschool-app\
│
├── proxy.js                       [13]  THE SECURITY GATE. Next 16 convention.
│                                       NOT middleware.js - that name is IGNORED.
├── package.json                   [-]  dependencies + npm scripts
├── package-lock.json              [-]  exact dependency versions (commit this)
├── next.config.mjs                [-]  Next.js config (near-empty, fine)
├── postcss.config.mjs             [-]  loads @tailwindcss/postcss
├── eslint.config.mjs              [-]  lint rules
├── jsconfig.json                  [-]  makes "@/lib/db" mean "<root>/lib/db"
├── .gitignore                     [-]  ignores .env*, node_modules, .next,
│                                       otp-helpers.ps1
├── .env.local                     [you] SECRETS. NEVER committed, never edited by AI.
├── AGENTS.md                      [-]  warns AI that Next 16 differs from training data
├── CLAUDE.md                      [-]  pointer to AGENTS.md
├── README.md                      [-]  human on-ramp
│
├── .vscode/
│   └── settings.json              [13] stops the CSS linter erroring on Tailwind v4 @theme
│
├── app/                                EVERYTHING URL-ADDRESSABLE
│   ├── layout.js                  [13]  wraps every page; theme pre-paint script
│   ├── globals.css                [13]  the ENTIRE design system (tokens + classes)
│   ├── page.js                    [13]  "/" home + epoch check + password-change gate
│   ├── favicon.ico                [-]
│   │
│   ├── login/page.js              [13]  "/login"
│   ├── forgot-password/page.js    [13]  "/forgot-password" - 3 steps in one route
│   ├── first-login/page.js        [13]  "/first-login" - forced password change
│   │
│   └── api/                            HTTP ENDPOINTS (backend)
│       ├── health/route.js        [01]  public health check
│       ├── branches/route.js      [01]  branch list (now needs a session)
│       ├── classes/route.js       [01]  class list (now needs a session)
│       └── auth/                  [13]
│           ├── login/route.js           POST - password login, lockout, audit
│           ├── logout/route.js          POST - clears this device's cookie
│           ├── otp/send/route.js        POST - quota + cooldown + email/SMS
│           ├── otp/verify/route.js      POST - checks code, issues reset ticket
│           ├── reset-password/route.js  POST - forgot-password finish
│           └── change-password/route.js  POST - signed-in change (private)
│
├── components/                         REUSABLE UI. No SQL, ever.
│   ├── ThemeToggle.js             [13]  light/dark switch
│   └── auth/
│       ├── LoginForm.js           [13]  phone + password form
│       ├── PasswordField.js       [13]  label + input + show/hide  ← REUSE
│       ├── OtpInput.js            [13]  6 boxes, auto-advance, paste ← REUSE
│       └── LogoutButton.js        [13]  sign-out button            ← REUSE
│
├── lib/                                SHARED BRAIN. Imported everywhere.
│   ├── db.js                      [01]  THE ONLY FILE THAT IMPORTS pg. FROZEN.
│   ├── auth.js                    [01→13]  sessions, cookies, JWT, password policy
│   ├── audit.js                   [13]  THE ONLY WRITER of audit_logs
│   ├── mailer.js                  [13]  sendMail() - nodemailer wrapper
│   ├── sms.js                     [13]  sendSms() - console | msg91 (stub)
│   └── repos/                          THE ONLY FILES ALLOWED TO CONTAIN SQL
│       ├── coreRepo.js            [01]  branches, classes, health counts
│       └── authRepo.js            [13]  profiles + otp_codes queries
│
├── db/
│   ├── schema.sql                 [you] 43 tables, 25 indexes. FROZEN - never edit.
│   ├── seed.sql                   [you] test data. FROZEN - never edit.
│   ├── Data.txt                   [you] notes about the seed data
│   └── migrations/
│       └── 002_auth_columns.sql   [13] APPLIED. session_epoch, password_changed_at.
│                                       (001_v1_1.sql is reserved for feature 14)
│
├── context/                            DOCUMENTATION. AI reads this folder first.
│   ├── project-overview.md
│   ├── architecture.md
│   ├── code-standards.md
│   ├── ui-context.md
│   ├── ai-workflow-rules.md
│   ├── progress-tracker.md
│   ├── 00-PROJECT-STRUCTURE.md         the 14-feature plan
│   ├── 00-MASTER-REFERENCE.md          THIS FILE - what exists today
│   ├── 01-0-explanation.md             feature 01 walkthrough
│   ├── 13-0-decisions.md               auth decisions - LOCKED
│   ├── 13-1-otp-and-auth-spec.md       OTP internals, SMS providers, DLT costs
│   └── 13-2-feature-13-reference.md    the full auth deep dive
│
└── public/                             served as-is at "/"
└── file.svg globe.svg next.svg vercel.svg window.svg
[-]  leftover create-next-app art, unused.
Safe to delete whenever.



Not in git, but on your machine: `node_modules/`, `.next/` (build cache),
`.env.local`, `otp-helpers.ps1` (PowerShell test helpers).

---

# 5. Every file — what it does and why

## 5.1 Root configuration

| File | What it does | Why it matters |
|---|---|---|
| **`proxy.js`** | Runs before every request. Blocks anonymous users, enforces role prefixes. | **The single most important file for security.** Next.js 16 renamed this convention from `middleware.js`; a file with the old name is silently ignored — no error, just an unprotected app. We hit that bug. Never rename it back. Default-deny: anything not explicitly public needs a session. |
| `jsconfig.json` | Maps `@/*` to the project root. | Why every import reads `@/lib/db` instead of `../../../lib/db`. Always use the `@/` form. |
| `postcss.config.mjs` | Loads `@tailwindcss/postcss`. | This is all the Tailwind v4 setup there is. **Never create `tailwind.config.js`.** |
| `next.config.mjs` | Next.js options. | Nearly empty on purpose. |
| `eslint.config.mjs` | Lint rules. | `npx eslint <file>` printing nothing means clean. |
| `.gitignore` | Keeps secrets and junk out of git. | Verified: `.env*` is ignored, so `.env.local` cannot be pushed by accident. |
| `.env.local` | Secrets, **your file only**. | AI never reads or writes it. **Restart `npm run dev` after every edit** — env vars are read once at boot. |
| `AGENTS.md` / `CLAUDE.md` | Tell AI tools that this Next.js differs from their training data. | The reason we now verify framework conventions in `node_modules/next/dist/docs/` before writing convention files. |

`.env.local` keys currently in use:


DATABASE_URL=postgres://school_app:<password>@localhost:5432/school
JWT_SECRET=<64 random hex characters>
SMS_PROVIDER=console
SMS_API_KEY=            SMS_SENDER_ID=            SMS_DLT_TEMPLATE_ID=
MAIL_PROVIDER=gmail     # console = print to terminal instead of sending
MAIL_USER=<gmail address>
MAIL_PASS=<16-char Google App Password, no spaces>
MAIL_FROM=Greenwood School <the same gmail address>


Future features will add `AI_*` and `VAPID_*` keys.

## 5.2 `lib/` — the shared brain

**Rule of thumb: if two features would both need it, it belongs in `lib/`.**

### `lib/db.js` 🔒 FROZEN — never modify, never recreate
The only file in the entire project that imports `pg`. Owns one connection pool
(`max: 15`), cached on `globalThis.__schoolAppPool` so hot-reload doesn't leak a
new pool on every save.

Exports `query(text, params)` for one-off statements and
`withTransaction(callback)` for multi-statement work that must succeed or fail as
a unit (Feature 04's fee payments, Feature 14's promotions).

*Why one pool:* PostgreSQL charges real memory per connection. Fifteen shared
connections serve hundreds of users; fifteen files each opening their own pool
would exhaust the server.

### `lib/auth.js` 🧠 EXTEND, never rewrite
Everything about identity that isn't SQL: signing and verifying session tokens,
cookie settings, session lengths, the password policy, and the reset ticket.
Created as a stub by Feature 01-P0 and **appended to** by Feature 13.

**It imports only `jose`, and it must stay that way.** `proxy.js` runs on the Edge
runtime, which cannot load `pg`. The moment this file imports the database, the
security gate stops working.

Most-used exports: `getSession(request)`, `requireRole(user, roles)`,
`createSessionToken(...)`, `sessionCookieOptions(role)`, `COOKIE_NAME`,
`validatePassword(password, { phoneNumber })`, `isPasswordExpired(role, changedAt)`.
Full list in `13-2-feature-13-reference.md`.

### `lib/guard.js` 🧠 the session gate (created during feature 09)
`getActiveSession()` (React-cached, for layouts), `requireActiveSession()`
(first line of every protected server PAGE - redirects on failure, enforces the
forced-password-change), `requireActiveApiSession(request)` (first line of every
protected API ROUTE - throws AuthError 401). This is the only place the
session_epoch kill-switch is checked against the database.
**Rule: ids and branchId come from `session` (numbers, from the JWT). The
`profile` row's BIGINT fields arrive from pg as STRINGS - never compare them
raw.**

### `lib/notify.js`, `lib/push.js`, `lib/notificationConstants.js` 🧠 (feature 09)
`createNotification()` is the ONLY way any feature sends a notification
(feature 01 calls it with `source: "attendance"`). `lib/push.js` is the only
code talking to phone push services. `notificationConstants.js` is the shared
zero-import vocabulary both browser and server may read. Deep detail:
`context/features/09-notifications/09-0-decisions.md`.

### `lib/attendance.js` 🧠 (feature 01)
Feature 01's tiny non-SQL helper: `todayIst()` and `notifyAbsences()`. Server
only. Pattern to copy if your feature needs the same shape of helper.

### `lib/format.js` 🧠 (feature 04)
Shared display formatting: `formatMoney()` (₹ Indian grouping, 2 decimals),
`formatDateIst()` / `formatDateTimeIst()`, `FEE_CATEGORIES`,
`feeCategoryLabel()`. **Zero imports — client-safe**, like
`notificationConstants.js`. Money is only formatted here, never calculated.

### `lib/ai.js` 🧠 (feature 03)
The AI helper: `draftReply(notes, context)` + `aiStatus()`. Talks to ANY
OpenAI-compatible endpoint via `AI_BASE_URL` / `AI_API_KEY` / `AI_MODEL`.
Gracefully "not configured" when env vars are missing; never throws. Server
only. Feature 07 will reuse it.

### `lib/complaintConstants.js` 🧠 (feature 03)
Zero-import shared limits/labels for the complaint form and routes
(SUBJECT_MAX, DESCRIPTION_MAX, REPLY_MAX, statuses).

### `lib/leaveConstants.js` / `lib/marksConstants.js` / `lib/timetableConstants.js` 🧠 (06/07/10)
Zero-import shared vocab per feature (browser + server share them). Merged in
from the leaves- session. NOTE (documented in the merge record): these keep
their own small date helpers; `lib/format.js` / `lib/attendance.js` have ours.
Deliberate for now - consolidate only as a deliberate cleanup task.

### `lib/repos/*.js` 🗄️ THE ONLY PLACE SQL MAY LIVE
One file per subject area. All queries parameterized (`$1, $2`) — this is the
project's SQL-injection defence, and it is absolute. Repos also alias snake_case
columns to camelCase (`full_name AS "fullName"`) so JavaScript never deals with
database naming.

- **`coreRepo.js`** [01] — branches, classes, counts.
- **`authRepo.js`** [13] — every `profiles` and `otp_codes` query: login lookups,
  failed-attempt counting, lockouts, `session_epoch`, password writes, OTP create/
  find/consume, the yearly quota and the 45-second cooldown.
- **`notificationRepo.js`** [09] — every notification query (bell reads, fan-out
  write, the Sent outbox).
- **`deviceTokenRepo.js`** [09] — every push-subscription query (shared with
  feature 02 later).
- **`attendanceRepo.js`** [01] — every attendance query: roster, today's class
  state, submit/modify/override transactions, parent summary, admin dashboard.

Future features add `feeRepo.js`, `marksRepo.js`, `attendanceRepo.js` and so on —
**new files, never a rewrite of an existing repo.** Need one extra query about
profiles? Add a function to `authRepo.js`.

⚠️ `pg` returns `BIGINT` as a **JavaScript string**. `profile.id` is `"1266"`.
Wrap with `Number()` before sending to a client. This regression already bit us once.

### `lib/audit.js` 🗄️ the only writer of `audit_logs`
`logAudit(entry, client = null)`. The optional second argument is a transaction
client, so an audit row can be written inside the same transaction as the action it
records — Feature 04 needs exactly that.

`AUDIT_ACTIONS` is a **closed list** of legal action strings:
`fee.payment`, `marks.save`, `marks.override`, `attendance.override`, `post.delete`,
`profile.change_review`, `admission.approve`, `auth.admin_login`, `auth.lockout`,
`promotion.run`, `promotion.school_run`, `student.move`.

*Ownership note:* the original plan created this file in Feature 14. Feature 13
needed it on day one for login auditing, so it was **built early**. Features 01,
04, 07, 08, 11, 12 and 14 must **import** it. **Do not recreate it. Do not invent a
new action string** — add one to the list deliberately, or use an existing one.

### `lib/mailer.js` and `lib/sms.js` 🧠 delivery
Deliberately mirror-images of each other, so swapping channels is trivial.

- `sendMail({to, subject, text, html})` → `{delivered, provider, messageId}`
- `sendSms({to, message})` → `{delivered, provider}`
- **Neither ever throws.** A dead mail server must not become a 500 on a parent's
  screen; the caller decides what to do with `delivered: false`.
- `MAIL_PROVIDER` = `console` | `gmail` | `smtp`. `SMS_PROVIDER` = `console` | `msg91`.
- `console` mode prints a banner to the dev terminal instead of sending — that is
  how every OTP test in Feature 13 was run, at zero cost.
- **The `msg91` branch is a stub.** Real SMS in India requires TRAI DLT
  registration (~₹5,000 one-time) plus ₹0.15–0.25 per message. Documented in
  `13-1-otp-and-auth-spec.md`.

Feature 09 (notifications) will add `lib/notify.js` for push, and should call these
two for email/SMS rather than re-implementing delivery.

## 5.3 `app/` — pages and endpoints

**Two kinds of file live here and they behave completely differently.**

| | Server component (default) | Client component (`"use client"` at the top) |
|---|---|---|
| Runs | On the server only | In the browser |
| Can read the DB via a repo | **Yes** (reads only) | **No** — must `fetch("/api/...")` |
| Can use `useState`, `onClick`, timers | No | Yes |
| Can export `metadata` | Yes | **No** |
| Ships JavaScript to the phone | No | Yes |

**Default to server components.** Make a file a client component only when it needs
interactivity — and then keep it small, usually by extracting just the form into
`components/`. That is exactly why `app/login/page.js` (server, holds the metadata)
and `components/auth/LoginForm.js` (client, holds the interactivity) are separate
files.

**Architecture rule, stated precisely:** `app/**/page.js` contains **no SQL**.
Server components **may** import repo functions for **reads** — `app/page.js` does,
and it saves a whole HTTP round trip on a slow phone. **All writes go through
`app/api/*` routes.** Client components may only use `fetch`.

### Pages that exist

| URL | File | Type | Purpose |
|---|---|---|---|
| `/` | `app/page.js` | server | Role redirector: sends each signed-in role to its own home. |
| `/login` | `app/login/page.js` | server shell + client form | Phone + password. |
| `/forgot-password` | `app/forgot-password/page.js` | client | Phone → code → new password, all in one route because each step depends on a short-lived cookie from the last. |
| `/first-login` | `app/first-login/page.js` | client | Forced change for temporary passwords and expired admin passwords. |
| `/admin`, `/teacher`, `/parent`, `/bus` | `app/<role>/page.js` | server | Role home pages (added by feature 09). proxy.js gates the prefixes by role. |
| `/attendance/teacher` | `app/attendance/teacher/page.js` | server | [01] Class grid → marking sheet (`?classId=`). |
| `/attendance/parent` | `app/attendance/parent/page.js` | server | [01] Child % + history (+ stand-in child picker). |
| `/attendance/admin` | `app/attendance/admin/page.js` | server | [01] School dashboard, class cards. |
| `/attendance/admin/class/[classId]` | `app/attendance/admin/class/[classId]/page.js` | server | [01] Absent list + admin edit. |
| `/fees/admin`, `/fees/admin/pay`, `/fees/admin/today` | `app/fees/admin/...` | server (+ kiosk client) | [04] Dashboard, kiosk, collections. |
| `/fees/admin/due/[category]`, `.../[classId]` | `app/fees/admin/due/...` | server | [04] Due drill-downs. |
| `/fees/admin/receipt/[receiptNumber]` | `app/fees/admin/receipt/...` | server | [04] Printable receipt (admin). |
| `/fees/parent`, `/fees/parent/receipt/[receiptNumber]` | `app/fees/parent/...` | server | [04] Child dues + receipts. |
| `/complaints/parent` | `app/complaints/parent/page.js` | server + client form | [03] File + track complaints. |
| `/complaints/admin` | `app/complaints/admin/page.js` | server shell + client inbox | [03] The ticket queue. |
| `/admin/broadcast`, `/teacher/broadcast` | `app/<role>/broadcast/page.js` | server | [09] Notification composer + Sent outbox (kept role-first). |
| `/leaves/teacher`, `/leaves/bus`, `/leaves/admin` | `app/leaves/<role>/page.js` | server + client | [06] My leaves / admin queue + tools. |
| `/marks/teacher`, `/marks/parent`, `/marks/admin` (+ `/admin/exams`, `/admin/class/[classId]`, `/parent/exam/[examId]`) | `app/marks/...` | server + client | [07] Entry grid, scorecards, analytics, exams admin. |
| `/timetable/admin`, `/timetable/teacher`, `/timetable/parent` | `app/timetable/...` | server + client | [10] Builder wizard, teacher week, class view. |

**URL generations:** feature pages are FEATURE-FIRST (`app/<feature>/<role>/`)
since 2026-08-14; the role home pages and 09's broadcast pages are the two
role-first exceptions. proxy.js gates both.

### API routes that exist

Every route returns `{ ok: true, data }` or `{ ok: false, error }` — never a bare
value, never an HTML error page.

| Route | Public? | Purpose |
|---|---|---|
| `GET /api/health` | Yes | `{"ok":true,"students":400}` — proves app + DB are alive |
| `GET /api/branches` | **No** | Branch list |
| `GET /api/classes` | **No** | Class list |
| `POST /api/auth/login` | Yes | Password login |
| `POST /api/auth/logout` | Yes | Clear this device |
| `POST /api/auth/otp/send` | Yes | Send a reset code |
| `POST /api/auth/otp/verify` | Yes | Check a code, issue the reset ticket |
| `POST /api/auth/reset-password` | Yes (ticket-guarded) | Finish a forgotten-password reset |
| `POST /api/auth/change-password` | **No** | Change while signed in |
| `GET /api/notifications` | **No** | My bell list / `?count_only=true` badge poll |
| `PUT /api/notifications/[id]/read` | **No** | Mark one read (idempotent) |
| `PUT /api/notifications/read-all` | **No** | Mark all read |
| `GET+POST /api/notifications/broadcast` | **No** (admin/teacher) | Audience preview + send |
| `GET /api/notifications/sent` | **No** (admin/teacher) | The outbox |
| `POST+DELETE /api/notifications/subscribe` | **No** | Push subscription save/release |
| `GET /api/attendance/students` | **No** (teacher/admin) | [01] Roster + today's submission state |
| `POST /api/attendance/submit` | **No** (teacher) | [01] First submission today (409 on repeat) |
| `POST /api/attendance/modify` | **No** (teacher) | [01] The one allowed edit (403 after) |
| `GET /api/attendance/parent-summary` | **No** (parent, own child only) | [01] Child % + history |
| `GET+POST /api/attendance/admin-summary` | **No** (admin) | [01] Dashboard + override |
| `GET /api/fees/summary` | **No** (admin) | [04] Branch money pulse, all 4 categories |
| `GET /api/fees/due` | **No** (admin) | [04] Class dues / unpaid students drill-down |
| `GET /api/fees/search` | **No** (admin) | [04] Kiosk search by parent phone |
| `POST /api/fees/pay` | **No** (admin) | [04] THE money transaction + parent alert |
| `GET /api/fees/today` | **No** (admin) | [04] Today's collections (IST calendar day) |
| `GET /api/fees/parent-summary` | **No** (parent, own child only) | [04] Child dues + receipts |
| `GET /api/fees/receipt/[receiptNumber]` | **No** (admin of branch / owning parent) | [03 retrofit] Real PDF download (pdfkit) |
| `GET+POST /api/complaints` | **No** (parent files; admin reads queue) | [03] Complaint create + lists |
| `GET+PATCH /api/complaints/[id]` | **No** (admin) | [03] Ticket detail + read/flag/reply/resolve |
| `POST /api/complaints/copilot` | **No** (admin) | [03] AI reply draft (503 when unconfigured) |
| `/api/leaves/*` (apply, my, queue, [id]/action, assign, approve-all, reset) | **No** | [06] Leave lifecycle + admin tools |
| `/api/marks/*` (context, submit, parent-summary, admin-analytics, report-pdf, exams, exams/[id]) | **No** | [07] Marks entry, views, exam CRUD, PDF |
| `/api/timetable/*` (templates, publish, teacher, class/[classId]) | **No** | [10] Templates, publish, reads |

**Standard route shape** — copy this skeleton for every new endpoint:
export async function POST(request) {
try {
const session = await getSession(request);          // 1. who is this?
if (!session) return NextResponse.json({ ok:false, error:"Not signed in" }, { status:401 });
requireRole(session, ["admin"]);                    // 2. are they allowed?
const body = await request.json();                  // 3. validate the input
// ...
const rows = await someRepo.doTheThing(...);        // 4. repo does the SQL
await logAudit({ ... });                            // 5. audit if it changed money/marks
return NextResponse.json({ ok:true, data: rows });  // 6. house-shaped reply
} catch (err) {
console.error("[route-name]", err);
return NextResponse.json({ ok:false, error:"Something went wrong" }, { status:500 });
}
}


Status codes: `400` bad input · `401` not signed in / bad credentials ·
`403` signed in but not allowed · `404` not found · `423` locked · `500` our fault.
The `catch` logs the real error to the server and returns a safe sentence — never
leak a stack trace or a SQL message to a browser.

### `app/globals.css` and `app/layout.js`

`globals.css` **is** the design system: `@theme` colour tokens for dark and light,
plus five shared classes — `.card`, `.pill`, `.cta`, `.field`, `.label-micro`.
Never hardcode a hex value in a component; use a token.

`layout.js` wraps every page, sets the real metadata, and carries an **inline
pre-paint script** that reads `localStorage('theme')` before the first paint, so a
dark-mode user never gets flashed with a white screen. Dark is the default.

## 5.4 `components/` — reusable UI

No SQL, no secrets, no direct database access — ever.

| Component | Reuse it for |
|---|---|
| `auth/PasswordField.js` | **Every** password input, anywhere in the app. Already used on three screens. |
| `auth/OtpInput.js` | **Any** short numeric code entry. Handles auto-advance, backspace and pasting all six digits at once. |
| `auth/LogoutButton.js` | Every sign-out control, in every future layout. Also releases the push subscription (feature 09). |
| `auth/LoginForm.js` | Specific to `/login`. Read it as the template for a form that POSTs and then navigates. |
| `ThemeToggle.js` | Drop it into any future header. |
| `BackLink.js` | [09] The back arrow at the top of every sub-page. Never `router.back()`. |
| `notifications/*` | [09] BellMenu + ComposeButton + PushSetup are mounted once in `app/layout.js`. BroadcastComposer etc. power the broadcast pages. |
| `attendance/AttendanceStatCard.js` | [01] Any big %-with-progress-bar stat card. |
| `attendance/StudentAttendanceList.js` | [01] Tap-to-toggle marking sheet (teacher + admin modes). |
| `attendance/ClassPicker.js` | [01] Grid of class cards (plain links). |
| `fees/StatCard.js` | [04] Clickable money stat card with soft-press. |
| `fees/DueTable.js` | [04] THE reusable table (columns/rows/rowHref), no client JS. |
| `fees/PayKiosk.js` | [04] The cash-counter flow (client). |
| `fees/ReceiptCard.js` | [04] Printable receipt (admin + parent share it); has the PDF download link. |
| `fees/CopyNamesButton.js` | [04] Clipboard copy of unpaid-student names. |
| `complaints/ComplaintForm.js` | [03] Parent complaint form (client). |
| `complaints/TicketQueue.js` | [03] Admin split inbox: queue, flags, reply, AI draft, resolve (client). |
| `leaves/*` (9) | [06] Apply form, my leaves, queue buttons, assign/reset modals (merged). |
| `marks/*` (4) | [07] MarksEntryTable (draft-backed grid), PerformanceCards, charts, ExamForm (merged). |
| `timetable/*` (6) | [10] BuilderGrid (dnd-kit), TimetableWizard, TimetableView, setup steps (merged). |

Future features add `components/fees/`, `components/marks/` and so on — folder per
area, PascalCase filenames.

## 5.5 `db/`

| File | Rule |
|---|---|
| `schema.sql` | 43 tables, 25 indexes. **FROZEN.** Never edited by a feature. |
| `seed.sql` | Test data. **FROZEN.** |
| `Data.txt` | Notes about the seed data. |
| `migrations/NNN_name.sql` | **The only way the database ever changes.** |

Migration rules: numbered, wrapped in `BEGIN; ... COMMIT;`, written so running them
twice is harmless (`ADD COLUMN IF NOT EXISTS`), applied by you in psql, and
committed to git. `002_auth_columns.sql` is applied. `001_v1_1.sql` is reserved for
Feature 14 — Feature 13 deliberately took `002` rather than disturb it.

**No application code may ever run `CREATE`, `ALTER` or `DROP`.** If a column seems
to be missing, stop and report it.

## 5.6 `public/`

Static files served at the root URL. Currently only the five leftover
`create-next-app` SVGs, none of which the app uses any more — safe to delete.
Feature 07 will add `public/uploads/` for photos (resized to WebP with `sharp`).

---

# 6. Shared file ownership — READ BEFORE CREATING ANYTHING

The anti-duplication table. "Owner" is the feature that created it; everyone else
**imports**.

| File | Owner | Used by | Rule |
|---|---|---|---|
| `lib/db.js` | 01-P0 | everything | Frozen. Import `query` / `withTransaction`. |
| `lib/auth.js` | 01-P0, extended by 13 | everything protected | Extend by appending. Never import `pg` into it. |
| `lib/guard.js` | 09 | every page + API route | First line of each. Take ids from `session`, not `profile`. |
| `lib/audit.js` | **13** (planned for 14) | 01, 04, 07, 08, 11, 12, 13, 14 | Import. Never recreate. Never invent an action. |
| `lib/mailer.js` | 13 | 13, 09, anything emailing | Import `sendMail`. |
| `lib/sms.js` | 13 | 13, 09 | Import `sendSms`. |
| `lib/notify.js` | 09 | every feature that notifies | `createNotification()` is the only write path. |
| `lib/push.js` | 09 | 09, 02 | Never import `web-push` directly elsewhere. |
| `lib/attendance.js` | 01 | 01 only | Feature-scoped helper (notifyAbsences, todayIst). |
| `lib/repos/coreRepo.js` | 01 | 01+ | Add functions; don't fork. |
| `lib/repos/authRepo.js` | 13 | 13, any feature reading profiles | Add functions; don't fork. |
| `lib/repos/notificationRepo.js` / `deviceTokenRepo.js` | 09 | 09, 02 | Add functions; don't fork. |
| `lib/repos/attendanceRepo.js` | 01 | 01, 03, 04 (reuses `getClassInfo`, `getOwnedStudent`, `getChildrenOfParent`, `getParentInfoForStudents`) | All attendance SQL lives here. |
| `lib/repos/feeRepo.js` | 04 | 04 | All fee/receipt SQL + the payment transaction. |
| `lib/repos/complaintRepo.js` | 03 | 03 | All complaint SQL + the lifecycle guards. |
| `lib/repos/authRepo.js` | 13 | 13, any feature reading profiles (03 added `listAdminIdsByBranch`; 06's `listAdminProfileIds` is its alias) | Add functions; don't fork. |
| `lib/repos/leaveRepo.js` | 06 | 06 (+ 01's future staff tab reuses `getOnLeaveToday`) | Merged in from the leaves- session. |
| `lib/repos/marksRepo.js` | 07 | 07 | Merged in from the leaves- session. |
| `lib/repos/timetableRepo.js` | 10 | 10 (+ 11's schedule widget reuses `getTeacherWeek`) | Merged in from the leaves- session. |
| `proxy.js` | 13 | whole app | **Add rules to it. Never create a second gate file.** |
| `app/layout.js` | 13 | whole app | Shared shell. Coordinate before changing. |
| `app/globals.css` | 13 | whole app | Add tokens/classes; never delete existing ones. |
| `app/page.js` | 13 | whole app | Contains the epoch and password-change gates. Preserve them. |
| `components/auth/*` | 13 | any feature with auth UI | Import. |
| `db/schema.sql`, `db/seed.sql` | you | — | Frozen. Migrations only. |
| `.env.local` | you | — | AI never touches it. |
| `app/api/health/route.js` | 01 | monitoring | Leave it alone. |

---

# 7. Where does new code go?

| I need to… | Put it here | Do NOT |
|---|---|---|
| Add a screen | `app/<name>/page.js` (server) | put SQL in it |
| Make that screen interactive | a client component in `components/<area>/` | make the whole page `"use client"` |
| Save or change data | `app/api/<area>/route.js` | write from a page |
| Write a SQL query | a function in `lib/repos/<area>Repo.js` | write SQL in a route or page |
| Share logic between features | a new `lib/<thing>.js` | copy-paste it twice |
| Protect a new URL | a rule in `proxy.js` | invent a second gate |
| Record something important | `logAudit()` | insert into `audit_logs` yourself |
| Add a column | `db/migrations/003_*.sql` | edit `schema.sql` |
| Add a colour or a card style | a token/class in `app/globals.css` | hardcode a hex value |
| Send an email or SMS | `sendMail()` / `sendSms()` | import `nodemailer` again |
| Record a decision | `context/<feature>-0-decisions.md` | leave it only in a chat |

**Splitting rule:** past roughly 200 lines, split the file.

---

# 8. The database

**43 tables, 25 indexes, one schema file.** Conventions across every table:

- Primary keys: `BIGINT GENERATED ALWAYS AS IDENTITY`
- Money: `NUMERIC(10,2)` — never `float`, which loses paise
- Moments in time: `TIMESTAMPTZ` · calendar days: `DATE`
- Flexible payloads: `JSONB` (e.g. `audit_logs.details`)
- Nearly every table carries `branch_id` — multi-branch from day one
- `created_at TIMESTAMPTZ NOT NULL DEFAULT now()` almost everywhere

Grouped by area:

| Area | Tables |
|---|---|
| Core | `branches`, `profiles`, `subjects`, `classes`, `students`, `student_enrollments`, `teacher_class_assignments`, `staff_details`, `school_calendar` |
| Auth | `otp_codes` *(owned by Feature 13)* |
| Attendance | `student_attendance`, `attendance_submissions`, `staff_attendance`, `leave_requests` |
| Exams & marks | `exams`, `exam_subjects`, `marks` |
| Fees | `fees`, `receipts`, `fee_installments` |
| Transport | `buses`, `bus_assignments`, `bus_alarms`, `device_tokens` |
| Communication | `groups`, `group_members`, `messages`, `message_reactions`, `complaints`, `notifications`, `notification_recipients` |
| Feedback | `feedback_templates`, `feedback_campaigns`, `feedback_responses` |
| Posts | `post_folders`, `posts`, `post_reactions` |
| Admissions | `admissions`, `profile_change_requests` |
| Timetable | `timetable_templates`, `timetables`, `timetable_slots` |
| Audit | `audit_logs` |

**The two tables you will touch constantly:**

`profiles` — every human who can log in.
`id, branch_id, role (CHECK admin|teacher|parent|bus), full_name,
phone_number UNIQUE, email, address, photo_url, password_hash,
must_change_password, last_login_at, failed_login_attempts, locked_until,
created_at` **+ `session_epoch` and `password_changed_at` from migration 002.**

`audit_logs` — the tamper-evident trail.
`id, branch_id NOT NULL, actor_id, action, entity_type, entity_id,
details JSONB DEFAULT '{}', created_at`.

**Indexes that already exist and matter:** `profiles.phone_number UNIQUE` (every
login rides it), `idx_profiles_branch_role`, `idx_otp_phone(phone_number,
created_at DESC)` (all four OTP queries ride this one), `idx_audit_branch_time`,
`idx_audit_entity`. Don't add an index for a column nobody searches on — it costs
write speed and buys nothing.

---

# 9. Running it locally
cd C:projectsschool-app
npm install
npm run dev                    # http://localhost:3000


Check it's alive: open `http://localhost:3000/api/health` → `{"ok":true,"students":400}`

Database, without retyping the password every time (session-only, never saved):


$env:PGPASSWORD = "<your db password>"
$psql = "C:Program FilesPostgreSQL16binpsql.exe"
& $psql -U school_app -d school -c "SELECT count(*) FROM students;"



Test logins — all seed accounts use `Pass@123`:
admin `9000000001` · teachers `9000000101`–`9000000120` ·
parents `9810000001`–`9810000400` · bus `9000000021`, `9000000022`.
Only staff rows have emails, on the **undeliverable** `@greenwood.test` domain;
admin was pointed at a real inbox for OTP testing. Parents have no email, so their
codes appear in the SMS box in the dev terminal.

### Gotchas that will waste your afternoon

1. **New `app/api/<folder>` returns 404 even though the file is right.** Turbopack
   caches its route table. Fix: stop the server, `Remove-Item -Recurse -Force .next`,
   `npm run dev`. Editing an existing file needs none of this.
2. **`.env.local` changes do nothing.** Env vars are read at boot — restart the
   dev server.
3. **PowerShell helper functions vanish.** Functions and `$global:` variables live
   only in the terminal that loaded them. Re-load with `. .\otp-helpers.ps1`
   (dot, space, path) in a **second** terminal — never the one running `npm run dev`.
4. **A new terminal opens in `C:\Users\<you>`,** not the project. `cd` first.
5. **`git` output opens a pager and seems frozen.** Already fixed globally with
   `git config --global core.pager cat`; press `q` if you meet it elsewhere.
6. **VS Code flags `@theme` in `globals.css` as an unknown at-rule.** That's the
   built-in CSS linter not knowing Tailwind v4. Silenced by `.vscode/settings.json`.
   Not a real error.
7. **Never paste the ```` ```powershell ```` fence line into a terminal** — it's
   formatting, not a command.

### Git

Two remotes: `origin` → `school-app` (stable, tested features only) and
`branches` → `school-app-branches` (work in progress). Feature 13 lives on
`all-features-in-13-are-done-with-testing`.

**Never run `git checkout <branch>` without asking** — it rewrites your working
files and has already caused one file-loss scare. `git checkout -b <new-branch>`
from where you are is safe. Branch names cannot contain spaces.

---

# 10. Anti-duplication checklist — run this before creating any file

Ask, in order:

1. **Does `lib/` already do this?** → `db.js` (SQL execution), `auth.js` (identity),
   `audit.js` (audit trail), `mailer.js` (email), `sms.js` (SMS).
2. **Does a repo already query this table?** → `authRepo.js` for `profiles` and
   `otp_codes`, `coreRepo.js` for branches/classes. **Add a function; don't fork
   the file.**
3. **Does `components/auth/` already have this widget?** → password input, OTP
   input, logout button.
4. **Does `globals.css` already have this style?** → `.card`, `.pill`, `.cta`,
   `.field`, `.label-micro`, plus all colour tokens.
5. **Am I about to write a second security gate?** → don't; add a rule to `proxy.js`.
6. **Am I about to write SQL outside `lib/repos/`?** → don't.
7. **Am I about to `ALTER TABLE` from code?** → don't; write a migration and stop
   for approval.
8. **Am I about to install a package?** → ask first.
9. **Am I about to create `middleware.js`?** → the file is `proxy.js` on Next 16.
10. **Am I about to create `tailwind.config.js`?** → v4 doesn't use one.

---

# 11. The 12 iron rules (from `ai-workflow-rules.md`)

1. No `CREATE`/`ALTER`/`DROP` in application code — stop and ask.
2. Never overwrite `.env.local`, `db/schema.sql`, `db/seed.sql`, or
   `app/api/health/route.js`.
3. Never recreate a shared file — import it.
4. No new npm packages without asking.
5. No refactoring outside the current scope.
6. Use exact table and column names from the schema.
7. One prompt at a time.
8. Parameterized SQL only, and only inside `lib/repos/`.
9. Route order: session → role → validate → repo → `{ok, data|error}`.
10. Ambiguity → ask, never guess.
11. Every delivery lists files changed, test steps, and a tracker block.
12. Never claim something works without giving the steps to verify it.

**Conflict priority:** the feature file's DB CONTRACT > the context files > the
current prompt > the AI's own ideas.

Three rules added by experience during Feature 13:

13. Next.js 16 changed **file conventions**. Verify against
    `node_modules/next/dist/docs/` before writing any convention file.
14. If an edit needs more than two find-and-replace operations in one file, output
    the **complete file** instead. Silent partial edits caused a 500 that cost an
    hour.
15. After any git recovery, **re-verify fixes made before it** — a recovery can
    quietly revert them. This happened once.

---

# 12. Feature status

| # | Feature | Status |
|---|---|---|
| 01-P0 | Skeleton: `lib/db.js`, auth stub, `coreRepo.js`, `/api/health`, `/api/branches`, `/api/classes` | **DONE** |
| **13** | **Auth, sessions, OTP, `proxy.js`, real `lib/auth.js`** | **DONE — fully tested 2026-08-05** |
| **09** | **Notifications, `lib/notify.js`, push, PWA, `lib/guard.js`, role home pages** | **DONE — tested 2026-08-11 (docs: `context/features/09-notifications/`)** |
| **01 (rest)** | **Attendance: teacher marking, parent view, admin dashboard + override, absence alerts** | **DONE — tested 2026-08-13 (docs: `context/features/01-attendance/`)** |
| **04** | **Fees: pay kiosk, dues drill-down, receipts, today's collections, parent view** | **DONE — tested 2026-08-13/14 (docs: `context/features/04-fees/`)** |
| **03** | **Complaints: parent submit + admin inbox + AI copilot shell. Feedback deferred (specced). pdfkit added; fee receipts now also download as real PDFs** | **DONE — tested 2026-08-14 (docs: `context/features/03-complaints/`)** |
| **06** | **Leaves: two buckets (casual/earned), half days, apply/approve/cancel, assign, year reset** | **DONE — merged 2026-08-14 (docs: `context/features/06-leaves/`)** |
| **07** | **Marks: entry grid, scorecards, PDF report cards, analytics. is_absent flag; per-student audit** | **DONE — merged 2026-08-14 (docs: `context/features/07-marks/`)** |
| **10** | **Timetable: drag-drop builder, templates, strict publish with conflict check, parent/teacher views** | **DONE — merged 2026-08-14 (docs: `context/features/10-timetable/`)** |
| 04 Fees (lib/audit.js ALREADY EXISTS from feature 13 - import it, do NOT
recreate it, and SKIP 14-Prompt1's "create lib/audit.js" task) -> 05 Groups -> 07 Marks ->
| 05, 07, 10, 02, 03, 06, 08, 12, 14, 11 | See `00-PROJECT-STRUCTURE.md` for the per-feature file manifests | Planned |

Build order: `01 P0 → 13 → 09 → 01 rest → 04 → 05 → 07 → 10 → 02 → 03 → 06 → 08 →
12 → 14 → 11 → deploy`.

**What Feature 13 delivered:** password login with 5-strike lockout and admin
audit rows · 100-day sliding sessions (30 for admins) in an httpOnly cookie ·
`session_epoch` as an instant log-out-everywhere switch · `proxy.js` default-deny
with role-prefix gates · email-first OTP password reset with a 30-per-year quota
and a 45-second resend cooldown · forced first-login password change · 30-day
admin password rotation · the Veritas Editorial app shell with light/dark themes.

**Known gaps at the end of Feature 13:** no role dashboards yet · no session-aware
navigation in the layout · real SMS blocked on TRAI DLT registration · Gmail App
Password is fine for development but not production · no CAPTCHA or IP throttling ·
4 unresolved npm advisories.

---

# 13. Quick reference card
Framework   Next.js 16.2.12 App Router, JavaScript, React 19.2.4
Database    PostgreSQL 16, raw pg, no ORM
Styling     Tailwind v4, CSS-first, NO tailwind.config.js
Security    proxy.js (NOT middleware.js), jose JWT, bcryptjs, session_epoch
Import path @/  ->  project root
API shape   { ok: true, data }  |  { ok: false, error }
SQL lives   ONLY in lib/repos/*.js, always parameterized
DB changes  ONLY in db/migrations/NNN_*.sql
Health      GET /api/health -> {"ok":true,"students":400}
Roles       admin | teacher | parent | bus
Login       10-digit phone number + password
Test creds  Pass@123

