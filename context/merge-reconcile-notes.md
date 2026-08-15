# Merge reconciliation — local folder ← Merged- repo (2026-08-14)

**What this file is:** the record of reconciling THIS working copy with the
manually-merged `akshaya993/Merged-` repository. The goal was one working
project with all six features (01 attendance, 03 complaints, 04 fees, 06
leaves, 07 marks, 10 timetable) and no loss of either session's work.

Read `context/merge-2026-08-14.md` first (how the two sessions were merged).
This file records what THAT merge got wrong and how this reconciliation
fixed it.

---

## 1. Mistakes found in the Merged- repo, and the correction applied

### 1.1 Encoding corruption (UTF-8 files read as Windows-1252 during the merge)

Twelve files in the repo carry a stray **BOM** at byte 0 and **mojibake**:
`·` was corrupted to `Â·`, `₹` to `â‚¹`, and em-dashes/quotes in the docs to
`â€"`/`â€™` etc. In the UI these would have rendered as garbage text.

| Repo file | Corruption | Correction |
| --- | --- | --- |
| `app/marks/teacher/page.js` | 3 × `Â·` + BOM | restored to `·`, BOM stripped |
| `app/marks/parent/exam/[examId]/page.js` | 1 × `Â·` + BOM | same |
| `app/timetable/parent/page.js` | 1 × `Â·` + BOM | same |
| `components/timetable/TemplateStep.js` | 2 × `Â·` + BOM | same |
| `app/api/fees/receipt/[receiptNumber]/route.js` | 1 × `â‚¹` + BOM | restored to `₹` (in a comment; the PDF itself intentionally prints "Rs" because pdfkit's Helvetica has no rupee glyph), BOM stripped |
| `context/features/01-attendance/01-0-decisions.md`, `01-1-files-explained.md`, `03-complaints/03-0-decisions.md`, `03-1-files-explained.md`, `03-2-feedback-future-spec.md`, `04-fees/04-0-decisions.md`, `04-1-files-explained.md` | mojibake + BOM | full CP1252 reverse-decode (the corruption was uniform in these), BOM stripped |

**How to avoid this ever again:** never edit/copy files through a
Windows-1252 editor or console paste. Keep everything UTF-8 (no BOM).

### 1.2 `README.md` — incomplete union

The repo's docs table **dropped the 06/07/10 doc rows** while its own Status
section referenced them, and its one attendance row pointed at
`features/01-attendance/01-0-explanation.md`, which does not exist (the real
files are `01-0-decisions.md` + `01-1-files-explained.md`; the similarly named
`context/01-0-explanation.md` at the context root is the older Prompt-0
walkthrough). Corrected: the table now lists every doc that actually exists.

### 1.3 Not a mistake, but verified on purpose

- `proxy.js`, `lib/repos/authRepo.js` (the `listAdminProfileIds` /
  `listAdminIdsByBranch` alias), `lib/repos/marksRepo.js` (server-side
  `scoreError`), the four role dashboards, `eslint.config.mjs` and the five
  lint fixes (ThemeToggle, BellMenu, forgot-password, MarksEntryTable,
  BuilderGrid) were all CORRECT unions/supersets in the repo and were adopted
  here verbatim (BOMs stripped).
- `db/schema.sql`, `db/seed.sql`, migrations 002–005: identical on both sides
  (line-endings only). The dev database already carries 004 + 005.
- `package.json`: identical on both sides (pdfkit + @dnd-kit included). No
  install was needed locally.

## 2. What this reconciliation did to the LOCAL folder

- Brought in the three missing features wholesale: attendance (5 API routes,
  4 pages, 3 components), fees (7 API routes, 8 pages, 5 components, receipt
  PDF route), complaints (3 API routes, 2 pages, 2 components, `lib/ai.js`
  with the AI-off stub), plus `lib/{attendance,format,complaintConstants}.js`
  and `lib/repos/{attendanceRepo,feeRepo,complaintRepo}.js`.
- Adopted the repo's superset shared files (listed above).
- Added the three other master-prompt files (01/03/04) for parity.
- Added the merge record + edge-case battery docs, and the 01/03/04 feature
  doc folders (repaired).

## 3. Verification

See the closing summary in the chat: lint, build, health check, a six-feature
smoke sweep, and the role-gate bounces were all run against this reconciled
folder.
