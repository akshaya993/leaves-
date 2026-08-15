# Feature 05 — Groups & Chat — Decisions

Status: **DONE — fully tested 2026-08-15** (build clean, lint 0 errors, all
flows verified live). Branch: built on `main` (post-merge codebase).
Read this before touching groups, messages, the `groups`/`group_members`/
`messages`/`message_reactions` tables, or any `/groups*` route.

If anything here conflicts with `05-GROUPS-master-prompts (1).md`, THIS FILE
WINS — every rule below was locked with the product owner.

---

## 1. Database — one DATA migration, zero DDL

`db/schema.sql` stayed frozen; all four group tables already existed with the
right indexes (keyset index on messages, partial unread index isn't needed
here — unread derives from `last_read_at`).

**`db/migrations/006_groups_can_message.sql`** (data only, re-runnable):
flips `can_message` to `true` for the 400 parent memberships in class groups.
Why: the owner changed the master file's "parents are read-only" rule to
"parents may post in their child's class group". Migrating the data keeps
`can_message` the single source of truth for posting — no special-casing in
code. Staff room and direct groups untouched.

Seed reality found at build time (no seeding needed): 16 class groups + 1
staff room ("Staff Room"), 453 memberships, 34 messages, 57 reactions.

## 2. The permission rules (owner-locked)

| Rule | Decision |
| --- | --- |
| Parents in class groups | **Read + post + attach + react.** No notices. No DMs of any kind (not parent↔parent, parent↔teacher, parent↔admin). |
| Teachers/admins | Everything parents can do, PLUS notices and 1-on-1 direct chats (staff↔staff, staff↔admin). |
| Bus role | **No groups at all** — `/groups` is gated to admin/teacher/parent, and the repo refuses to add bus members. |
| Admin management | Admin can create staff-type groups, and add/remove members in any branch group. Parents may only ever be added to CLASS groups. Admin sees every class/staff group in the sidebar BUT still must be a member to read its messages (a real privacy boundary; the office can add itself via the panel when needed). Other people's direct chats are never listed for anyone. |
| Notice flag | `is_notice` is staff-only; a parent's `is_notice:true` is a hard 403. |
| Sender labels | Every message shows the sender's name + role, with a teacher's core subject ("Teacher · Mathematics") — the owner's explicit ask. |

## 3. Notices: push-ONLY, no bell row (owner's rule, differs from other features)

Every other feature notifies via `createNotification` (bell + buzz). Groups
notices are the deliberate exception: they go through `lib/push.js`
(`sendPushToProfiles`, priority `urgent`) with **no bell row** — the owner:
"notification should reach mobile but no need to be reflected in bell".
`linkUrl` = `/groups?g=<id>`, so tapping the push opens that exact group
(the page reads `?g=` via searchParams). Notices bypass mute by design.
Normal chatter never pushes (badges only). Verified: zero
`source='groups'` rows in `notifications` after a notice; the push pipeline
ran (dead tokens pruned, live ones silent-success per feature 09's design).

## 4. Attachments: images + PDFs, no new packages, auth-served

The owner wanted image + PDF + text sharing in groups, without the Next
16.3.0 upgrade and without `sharp` (blocked until that upgrade).

- Uploads ride Next's NATIVE `request.formData()` multipart parsing — **zero
  new packages**.
- Files are stored OUTSIDE `public/` (at `uploads/groups/<groupId>/<uuid>.<ext>`,
  gitignored) and served ONLY through `GET /api/groups/file?path=…`, which
  checks a signed-in session AND membership in the owning group before
  reading the disk. A forwarded link is useless to a non-member.
  (Verified: member 200, non-member 403, traversal attempt 400.)
- Mime allowlist: jpg/png/webp/pdf; 5 MB cap; original filenames are metadata
  only (UUIDs on disk, so no traversal and no overwrite-by-name).
- `lib/chatUploads.js` is groups-scoped; Feature 12 will still create its own
  `lib/uploads.js` (with sharp resizing) for posts. No ownership clash.
- `messages.image_url` holds the stored path for BOTH images and PDFs (the
  column name predates PDFs; the UI branches on the extension). Documented
  tradeoff, no schema change.

## 5. Architecture notes

- `lib/groupConstants.js` — zero imports (the house rule): emoji set,
  message/file limits, page size, poll cadence, `senderRoleLabel`.
- `lib/repos/groupRepo.js` — every SQL statement. Unread counts are DERIVED
  (`messages.created_at > group_members.last_read_at`, excluding my own),
  never stored. Messages page by keyset in both directions (`?after=` for the
  poll, `?before=` for history), never OFFSET. `GroupError(message, status)`
  matches the other features' error shape.
- 8 routes under `app/api/groups/`: `route.js` (GET mine / POST create),
  `[id]/messages` (GET keyset + markRead; POST JSON or multipart),
  `[id]/members` (GET privacy-stripped / POST+DELETE admin manage),
  `[id]/prefs` (PATCH mute/archive, self only), `[id]/react` (POST toggle),
  `direct` (POST staff-only create-or-open), `file` (GET auth-checked).
- Polling: 5 s for the open chat, 30 s for the sidebar list, both paused when
  the tab is hidden (the BellMenu pattern). Swappable for SSE later without
  UI changes (the poll is one function inside `ChatWindow`).
- One client root (`components/groups/GroupsApp.js`) owns state — the
  timetable wizard pattern. The page (`app/groups/page.js`) is a server shell
  that reads initial data via the repo.
- proxy.js gates `/groups` to admin/teacher/parent; dashboard cards added to
  the teacher/parent/admin home pages.
- The members panel strips in SQL, not CSS: a parent's response physically
  lacks profile ids and contact fields.

## 6. What this feature owes later features

1. **Feature 11 (profiles):** the members panel's staff rows will become real
   profile popups when profiles exist; the direct-chat tables/APIs are
   already built for the 1-on-1 inboxes (zero schema change needed).
2. **Feature 14 (promotions):** class-group membership sync on promotion runs
   belongs to 14 (the DB contract said so from day one). Manual admin
   add/remove coexists; a promotion run may overwrite it.
3. **Feature 12 (posts):** will add `lib/uploads.js` with sharp resizing
   after the Next upgrade; chat attachments stay as-is (no coupling).
4. **Reactions freshness:** reactions update live for the reacting user;
   other members see them on the next full load (a deliberate v1 tradeoff —
   live reaction pushes would need SSE).

## 7. Test evidence (all live, 2026-08-15)

- Migration 006: 400 parent rows flipped; all 453 members can post.
- Sidebar: teacher sees Staff Room; parent sees only their child's class
  group; admin sees all class/staff groups (never others' DMs).
- Posting: parent posts text in class group (200); parent's notice → 403;
  teacher notice in Staff Room → 200 and push fired (bell stayed empty).
- Reactions: react → 200; same emoji again → removed; different emoji →
  switched. Cross-group reaction → 404.
- DMs: parent tries → 403; teacher↔teacher → created (group 35) and reopens
  the same group on a second call.
- Uploads: PNG + PDF stored with UUIDs; EXE rejected (400); member downloads
  (correct content-type); non-member 403; traversal 400.
- Admin: created "Math Committee" with 2 teachers; added a member; removed
  one; remove-non-member → 404; parent-into-staff-group → 400.
- Prefs: mute + archive round-trip; archived group sinks to the Archived
  folder; muted group shows the red dot instead of a count.
- Privacy: parent member list has NO profileId fields; admin's does.
- Non-member reads messages → 403. Bus opens `/groups` → bounced home.
- Regression: health `{"ok":true,"students":400}`; leaves, marks, timetable,
  attendance, fees, complaints pages all 200; `npm run lint` 0 errors;
  `npm run build` clean (8 groups routes).

---

## 8. The correction round (2026-08-15, owner feedback after using the build)

The owner used the feature and reported issues; each was fixed and re-tested.
This section is the permanent record - it overrides earlier sections where
they conflict.

### 8.1 Add-member picker was wrong for class groups
**Report:** "only one teacher in the group; the add list shows no teachers".
The candidates query for class groups listed ONLY that class's parents.
**Fix:** class-group candidates = ALL branch staff + that class's parents,
minus existing members (the seed puts just the class teacher + admin into
each class group). The picker moved to the TOP of the members panel. Parent
add/remove round-trips verified at the DB level.

### 8.2 Sidebar showed message previews
**Report:** "when clicking the classes I see descriptions like 'notice
meeting'". The sidebar's last-message preview line leaked message content.
**Fix:** preview line removed; the sidebar shows group names + unread badges
only.

### 8.3 Admin saw every group
**Report:** "accounts should only be reflected with the groups they are
into". My membership-widening for admins was wrong.
**Fix:** `GET /api/groups` is membership-only for EVERY role
(`getAllGroupsForAdmin` was removed as dead code). The seed already places
the admin in every class group + Staff Room, and group creators are now
auto-added as members, so management coverage is complete. An admin can join
any group via the members API if ever needed (verified live).

### 8.4 In-chat notices confused the model
**Report:** "why are we able to see notices there?". The is_notice banner
mixed two announcement systems.
**Fix (owner-approved):** the Notice toggle and banners are REMOVED from
chat. Announcements are now PINS created from the broadcast composer. Old
is_notice rows render as plain messages; no data touched.

### 8.5 The image-emoji "bug" was a UI illusion
**Report:** "sending an image attaches an emoji automatically".
**Investigation:** the DB held ZERO reaction rows on the test uploads - no
backend bug. The bare 😊 react button under every bubble READ as an emoji
attached to the message.
**Fix:** the trigger is now an explicit text "React" pill.

### 8.6 NEW: pinned messages (migration 007, owner-approved)
The broadcast composer gained an optional "Pin to groups" section: pick any
of your class/staff groups (select/deselect freely) and a duration (1-30
days). A pin is a `messages` row with the new nullable `pinned_until` column
set (DML only beyond the one column; the owner explicitly approved the
column). Pins render in a pinned strip at the top of the group AND in the
chat stream (owner's choice). Expired pins hide automatically (computed from
`pinned_until`, verified live by ageing one with an UPDATE). Removal early:
the pin's creator or any admin (verified: a non-creator non-admin teacher got
403). The pin creates NO extra notification row - the broadcast's own
bell+push fan-out is the notification (verified in the DB).

**New endpoints:** `POST /api/groups/[id]/pin` (teacher/admin, member,
can_message) and `DELETE /api/groups/[id]/pin?messageId=` (creator/admin).
**Touched existing file outside the feature:** `components/notifications/
BroadcastComposer.js` (additive pin section only; the broadcast logic is
untouched) and `lib/repos/groupRepo.js`, plus the groups UI files.

---

## 9. Correction round 2 (2026-08-15, owner's second test pass)

### 9.1 The DM crash (real bug, mine)
**Report:** tapping "Message" on a teacher crashed with
`Promise.prototype.then called on incompatible receiver null`.
**Cause:** a leftover nonsense line in `GroupsApp.js`'s `onOpenDirect`
(`refreshGroups().then?.call?.(null)`) — it ran AFTER the DM was actually
created, so the group existed but the UI never opened it.
**Fix:** the line is deleted. DM flow verified end to end (open → send → the
other staff member reads it with the sender label).

### 9.2 Push on EVERY message (owner rule change)
**Report:** "when a message is sent in groups they are not getting notified -
they should get a mobile buzz."
**Was:** only notices pushed. **Now:** every sent message pushes to the
group's members (title = group name, body = message preview, tapping opens
`/groups?g=<id>`). Fire-and-forget after the response, `priority:
'important'` (buzzes without emergency urgency). Still NO bell rows (the bell
is for the notification system; chat lives in the group - verified: zero
`source='groups'` rows).

### 9.3 Mute now means "no buzz" (owner rule)
Muted members are excluded from message pushes (`listMemberIdsForPush` filters
`is_muted = false`) while still showing the red-dot unread badge. Verified by
recipient math: staff room 21 members − sender − 1 muted = 19 recipients.

### 9.4 Admin can DELETE groups
**Report:** "admin can create, name, AND delete groups".
**Fix:** `DELETE /api/groups/[id]` (admin, branch-scoped) +
`deleteGroup()` in the repo - one transaction, correct order because
`messages.group_id` has NO cascade: reactions → messages → members → group.
The members panel (admin, non-direct groups) has a "Delete this group" button
with an explicit no-undo confirmation. Verified: a disposable group with a
message deleted to 0 rows everywhere.

---

## 10. Correction round 3 (2026-08-15, owner's third test pass)

### 10.1 Rename + Delete live in the row menu now, and class groups are untouchable
**Report:** "delete feature and editing the name were not implemented; the
3-lines menu on a group should offer renaming; deleting or editing CLASS
groups must NOT be possible."
**Fix:** the sidebar row's `⋯` menu now offers **Mute/Unmute, Archive,
Rename group, Delete group**. Rename and Delete appear only for ADMINs and
only on STAFF-type groups - the repo enforces the same rule for hand-crafted
requests (class/direct renames and deletes answer 400; non-admins get 403).
Rename is an inline row edit (Enter saves, Escape cancels). New API:
`PATCH /api/groups/[id]` (`renameGroup`). The members-panel delete button
from round 9.4 was REMOVED - one place only, as the owner framed it.
Verified: staff-group rename persists; class/direct rename and delete
refused; teacher gets 403; empty name 400.

### 10.2 Notifications open the group they came from
**Report:** "when someone clicks a notification it should directly open that
group."
**What already worked:** chat-message pushes carry `linkUrl=/groups?g=<id>`,
`sw.js` navigates the open tab (or opens one), and `/groups` preselects the
linked group.
**The gaps fixed now:** (a) `GroupsApp` watches `?g=` at runtime via
`useSearchParams`, so a notification tapped while ALREADY in /groups still
lands in the right room (the zero-timeout defers the state sync, per the
project's lint rule); (b) when a broadcast is ALSO pinned into groups, its
notification's `link_url` is now the FIRST pinned group's deep link (verified
in the DB: broadcast 137 carries `/groups?g=34`, 423 recipients).


