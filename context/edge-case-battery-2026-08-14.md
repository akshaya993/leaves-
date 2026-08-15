# Edge-Case Battery — 2026-08-14 (post-merge, all six features)

**What this is:** the record of the full edge-case test pass run AFTER the
two-session merge (see `merge-2026-08-14.md`). Every row below was executed
live against the dev database through the real API, in the merged app.

Result summary: **47 checks, 46 passed as-designed, 1 real bug found and
fixed** (marks decimal validation - see below). `npm run lint` exit 0,
`npm run build` compiles, `/api/health` = `{"ok":true,"students":400}` at the
end of everything.

---

## 01 Attendance (7/7)

| # | Test | Result |
|---|---|---|
| 1 | Double submit same class+day | 409 "already submitted" |
| 2 | Teacher modify past the one-edit limit | 403 "Modification limit reached" |
| 3 | Modify a class never submitted today | 404 |
| 4 | `classId=abc` | 400 |
| 5 | Parent reads another family's child | 403 |
| 6 | Parent POSTs to submit | 403 |
| 7 | Anonymous | 401 |

## 04 Fees (7/7)

| # | Test | Result |
|---|---|---|
| 1 | Overpay (₹999 on ₹500 due) | 400 with the real due in the message |
| 2 | Amount `0` / `abc` / `100.005` | 400 each |
| 3 | Pay an already-settled fee | 400 "exceeded the due (₹0.00)" |
| 4 | Search an unknown phone | 404 "No parent found" |
| 5 | Another parent opens receipt #101015 | 404 (existence not leaked) |
| 6 | Parent POSTs a payment | 403 |
| 7 | **Race:** two simultaneous ₹500 payments on a ₹500 due | exactly one won (balance ₹0.00); the loser was refused with the post-lock balance |

## 03 Complaints (13/13)

| # | Test | Result |
|---|---|---|
| 1-3 | Empty subject / empty description / 151-char subject | 400 each |
| 4-8 | Lifecycle on ticket 5: resolve-without-reply -> 400; reply -> stays `read` + parent notified; resolve -> 200; re-resolve -> 409 | all exact |
| 9 | PATCH read on unknown id | 200 (deliberate: read-ack is idempotent - see note) |
| 10-11 | parent PATCH / teacher GET | 403 both |
| 12 | Copilot unconfigured | 503 naming the missing env vars |
| 13 | Flag toggle | true then false |

**Design note on #9:** `read` on a nonexistent ticket answers 200 (a no-op
acknowledgement), while `flag`/`reply`/`resolve` 404 on it. Deliberate:
complaints are never deleted, so the read path only ever acknowledges.

## 06 Leaves (14/14)

| # | Test | Result |
|---|---|---|
| 1 | Overlap with an approved request | 400 "overlap an existing leave request" |
| 2 | Backdated start | 400 "cannot start in the past" |
| 3 | Sunday-only range | 400 "Sundays are not counted" |
| 4 | Half-day spanning two dates | 400 "must start and end on the same date" |
| 5 | 60-day request on a 38-day balance | 400 with the exact available count |
| 6 | Parent applies (leaves are staff-only) | 403 |
| 7 | Anonymous apply | 401 |
| 8 | Apply -> balance 4->5 -> cancel -> refunded to 4 | exact |
| 9 | Cancel someone else's request | 403 |
| 10 | Cancel an already-approved request | 400 |
| 11 | Apply -> admin rejects -> balance refunded | exact |
| 12 | Year reset without `{confirm:true}` | 400 |
| 13 | Assign amount 0 and 31 | 400 both (bounds 1-30) |
| 14 | Approve-all | approved the 1 pending; queue then 0 |

## 07 Marks (9/9, one real bug found+fixed)

| # | Test | Result |
|---|---|---|
| 1 | Score 101 of 100 | 400 "Cannot exceed 100" |
| 2 | **Score 85.555 (3 decimals)** | **was 200 (bug) -> now 400** "At most 2 decimal places" |
| 3 | Negative score | 400 |
| 4 | Blank rows submitted | 400 "Nothing to save" (never written, never zeroed) |
| 5 | Unchanged resubmit (88 -> 88) | `changedCount: 0` - NO audit row written |
| 6 | Subject not in the exam's scheme | 404 |
| 7 | Bogus exam id | 404 |
| 8 | Parent reads another child | 403 |
| 9 | Report card PDF (own child) | 200, real `%PDF-` bytes, 84 KB |

### The bug the battery caught (and fixed)

`lib/repos/marksRepo.js` validated score RANGE server-side but never the
"max 2 decimals" rule - it existed only in the browser's `scoreError()`. A
hand-crafted request could store a 3-decimal score (Postgres silently rounded
it). **Fix:** the repo's validation loop now calls the shared `scoreError()`,
so browser and server enforce the identical rule (their own docs always
claimed this - the code now matches). Behavior for every legitimate flow is
unchanged. The reference session should port this one-line hardening back.

## 10 Timetable (8/8)

| # | Test | Result |
|---|---|---|
| 1 | Publish a partial grid | 400 "The grid is incomplete - 1 of 10 slots filled" |
| 2 | Publish a bad structure (99 periods) | 400 |
| 3 | Class with no timetable | 404 |
| 4 | Duplicate template name | 409; new name -> 200; delete -> 200 (cleaned up) |
| 5 | Parent on `/timetable/admin` | bounced (307) |
| 6 | Bus on the teacher timetable API | 403 |
| 7 | Teacher on publish | 403 (admin only) |
| 8 | Reads | teacher week 48 slots; parent class view 48 slots; parent on another child's class -> 403 |

---

## Test residue left in the dev DB (pre-launch cleanup list grows)

- Leaves: ids 11 (approved), 12 (cancelled), 13 (rejected) + their
  notifications; the approve-all sweep also approved the leaves- session's
  leftover id 9.
- Complaints: id 5 (edge-test ticket, resolved) + notifications.
- Marks: student 401's English score was restored to the seed value (76)
  after the upsert tests; 417's English has `is_absent=true` from the toggle
  test (flip it back via the UI or leave for launch cleanup).
- Fees: receipts up to #101020 (the race winner) on the shared list from the
  04 battery.
