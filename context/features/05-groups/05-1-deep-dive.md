# Feature 05 — Groups & Chat — Deep Dive (file-by-file, flow-by-flow)

> **UPDATE 2026-08-15:** after owner feedback, this feature changed shape:
> in-chat notices were REMOVED (announcements are now PINS from the broadcast
> composer, with `messages.pinned_until` from migration 007); the sidebar
> shows membership-only for every role and no message previews; the
> members-panel add picker moved to the top and covers staff + the class's
> parents; the react trigger is a text "React" pill. The correction round is
> recorded in `05-0-decisions.md` section 8. Two passages below were updated
> to match: the route table and the journeys.

The long reference, same shape as the other features' deep dives. Per file:
plain-English purpose, **UI** / **logic** / **data**, imports and why, who
imports it, edge cases. WHY lives in `05-0-decisions.md`; this file is WHAT
exists and HOW it connects.

---

# PART A — THE BIG PICTURE

```
app/groups/page.js ............... server shell: session + initial data
components/groups/GroupsApp.js ... client root (owns selected group + panels)
   GroupSidebar.js ............... hierarchy, badges, mute/archive menus
   ChatWindow.js ................. bubbles, notices, reactions, input, poll
   MembersPanel.js ............... group info + admin manage + staff DMs
   NewGroupModal.js / NewChatModal.js
        |  fetch("/api/groups/...")
        v
app/api/groups/* ................. session -> role -> membership -> repo
        |
        v
lib/groupConstants.js ............ shared limits/labels (zero imports)
lib/repos/groupRepo.js ........... every SQL statement
lib/chatUploads.js ............... the only way attachments reach disk
lib/push.js (feature 09) ......... notice phone buzz (no bell row - owner's rule)
        |
        v
PostgreSQL: groups · group_members · messages · message_reactions
Disk: uploads/groups/<groupId>/<uuid>.<ext> (gitignored, auth-served)
```

The golden rules:
1. Unread counts are DERIVED from `last_read_at` — never stored counters.
2. A group id from the client proves nothing; membership is checked in SQL
   every time.
3. Parents get no profile ids and no contact info anywhere — the members
   query omits the columns (SQL stripping, not CSS hiding).
4. Only notices buzz phones, and notices never write bell rows.

---

# PART B — THE FILES

## B1. `db/migrations/006_groups_can_message.sql` — DATA (one-time)

Flips class-group parent memberships to `can_message = true` (the owner's
"parents can post in the class group" rule). Data only, re-runnable, no DDL.

## B2. `lib/groupConstants.js` — LOGIC (shared, zero imports)

**Imported by:** the chat components (browser) and the routes (server).
**Serves:** `EMOJI_OPTIONS` (the picker set), `MESSAGE_MAX` (2000),
`MESSAGES_PAGE` (50), `POLL_MS` (5000), `FILE_MAX_BYTES` (5 MB),
`ALLOWED_UPLOADS` (mime → extension), `GROUP_TYPES`, `GROUP_NAME_MAX`, and
`senderRoleLabel(role, subject)` — the "Teacher · Mathematics" label rule in
exactly one place.

## B3. `lib/repos/groupRepo.js` — DATA (every SQL statement)

**Imports:** `query`/`withTransaction` from `@/lib/db`. Nothing else.
**Imported by:** the 8 group routes + `app/groups/page.js`.

- `getUserGroups(profileId)` — my groups with prefs, derived unread counts,
  last-message preview; direct groups get the OTHER person's name as the
  display name.
- `getAllGroupsForAdmin(branchId, profileId)` — every class/staff group in
  the branch + the admin's own DMs (others' DMs excluded by construction).
- `getGroupIfMember(groupId, profileId)` — THE membership wall (403).
- `getMessages(groupId, {beforeId, afterId, limit})` — keyset both ways; each
  message carries sender name/role/core-subject and a JSON-aggregated
  reaction list. One query, no per-message loops.
- `sendMessage(...)` / `markRead(...)` / `listMemberIdsForPush(groupId,
  excludeSenderId)` (notices bypass mute — no mute filter, by design).
- `toggleReaction(messageId, profileId, emoji)` — same emoji twice removes
  it; a different one switches (the PK allows one per member per message).
- `getMembers(groupId, viewerRole)` — TWO shapes: parents get
  name/role/subject only (no ids at all); staff also get profile ids +
  can_message.
- `setPrefs(groupId, profileId, {isMuted, isArchived})` — whitelisted columns.
- `createStaffGroup({branchId, name, memberIds, createdBy})` — transaction;
  only admin/teacher ids may be added to a staff group.
- `addMemberToGroup` / `removeMemberFromGroup` — admin, branch-scoped, with
  the owner's membership rules enforced (parents only into class groups; bus
  never).
- `getOrCreateDirectGroup({branchId, userA, userB})` — staff-only pair; finds
  the existing pair group or creates it in one transaction.
- `listStaffDirectory(branchId, excludeProfileId)` — the DM/new-group picker.
- `listCandidatesForGroup(branchId, groupId)` — who CAN be added (class
  group: that class's parents; staff group: branch staff; direct: nobody).

**Errors:** `GroupError(message, status)` — same catch-by-name pattern.

## B4. `lib/chatUploads.js` — LOGIC/DATA (server-only)

**Imports:** `node:crypto/fs/path` + the shared constants. Never imported by
a client component.
**Serves:** `saveChatAttachment(groupId, file)` (mime + size validation,
UUID filename, writes under `uploads/groups/`) and
`readChatAttachment(storedPath)` (strict path regex + a
`path.resolve`-inside-root check; 400 on tricks, 404 on missing).
`UploadError` matches the shared error shape.

## B5. The API routes — LOGIC (write doors)

All routes: `requireActiveApiSession()` → `requireRole` → membership (where
applicable) → validate → repo → `{ok, data|error}`.

| Route | Methods + roles | What it does |
| --- | --- | --- |
| `groups/route.js` | GET (all three roles) / POST (admin) | my groups (admin: branch-wide manage view) / create a staff group |
| `[id]/messages/route.js` | GET / POST — members | GET: keyset pages (`?after=` poll, `?before=` history) + marks read. POST: JSON or multipart (one attachment); can_message required; `is_notice` staff-only; notice → urgent push, fire-and-forget, NO bell row |
| `[id]/members/route.js` | GET / POST / DELETE | GET: privacy-stripped list (admin may list without membership; messages still need it). POST/DELETE: admin add/remove. `?candidates=true`: the add-picker source |
| `[id]/prefs/route.js` | PATCH — the caller only | mute / archive |
| `[id]/react/route.js` | POST — any member (parents included) | toggle one emoji; the message must belong to THIS group |
| `direct/route.js` | POST — admin/teacher only | open-or-create a 1-on-1; parents/bus get 403 from the repo |
| `file/route.js` | GET — members only | streams one attachment after the membership check |

## B6. The page and components — UI

| File | Type | Job |
| --- | --- | --- |
| `app/groups/page.js` | server | session, `?g=` deep link, initial groups (+ staff directory for staff) via repo reads, hands off to the client root |
| `components/groups/GroupsApp.js` | client | owns state; sidebar drawer on mobile; members panel + the two modals; 30 s visibility-gated list refresh; keeps the URL at `?g=<id>` (push deep links land here) |
| `GroupSidebar.js` | client | Class N → sections hierarchy, Staff section, Direct section, Archived folder; unread count pills (red dot when muted); per-row ⋯ menu (mute/archive); New chat (staff) / New group (admin) |
| `ChatWindow.js` | client | bubbles (mine right, theirs left), sender labels (name + role/subject), full-width notice banners, image/PDF attachment rendering (served via the auth route), reaction pills + picker, load-older button, 5 s visible-only keyset poll, the input bar (attach, Notice toggle for staff, Enter-to-send), read-only notice for members who can't post |
| `MembersPanel.js` | client | the slide-out: parent-safe rendering (whatever the API sends, nothing more), Message buttons for staff-on-staff, admin add/remove |
| `NewGroupModal.js` | client | admin: name + staff checklist → POST /api/groups |
| `NewChatModal.js` | client | staff: searchable staff list → POST /api/groups/direct → opens the chat |

## B7. Existing files touched

- `proxy.js` — one new gate: `/groups` → admin/teacher/parent.
- `app/teacher/page.js`, `app/parent/page.js`, `app/admin/page.js` — one
  GROUPS link card each.
- `.gitignore` — `/uploads` added (chat attachments are never committed).
- Nothing else. No other feature's file changed.

## B8. Reused, not rebuilt

`lib/guard.js` · `lib/auth.js` · `lib/push.js` (feature 09's exact push path,
including its never-throws + token-pruning behaviour) · the `*Constants.js`
zero-import pattern · the `LeaveError`-style error shape · BackLink/the card,
pill, cta, field classes · the BellMenu visibility-pause polling pattern ·
the timetable wizard's single-state-owner pattern.

---

# PART C — THE JOURNEYS

## C1. A parent uses the class group

1. `/parent` → GROUPS card → `/groups`: their child's class group (only).
2. Reads the history, taps 😊 on a teacher's message, picks 👍.
3. Types a question (text or with a photo/PDF attached) → Send → it appears
   for everyone; the sidebar previews it.
4. The parent CANNOT: post a notice (403), open a direct chat (403), see any
   parent's id or contact info (columns never sent).

## C2. A teacher posts a notice

1. `/groups` → Staff Room → writes "Staff meeting at 4 PM", toggles
   **Notice**, sends (a confirm warns that phones will buzz).
2. The message renders as a highlighted banner in the group.
3. Every other member's PHONE buzzes (urgent push). The bell stays empty —
   owner's rule. Tapping the push opens `/groups?g=34`.

## C3. Staff direct message

Teacher → "New chat" → picks a colleague → the 1-on-1 opens (existing group
reused, or created). Parents never see the button; the API refuses them too.

## C4. Admin manages membership

`/groups` → any class/staff group → Members → remove someone, or open the
add-picker (class groups offer that class's parents; staff groups offer
branch staff) → Add. "New group" creates a named staff room. To READ a group
they're not in, the admin adds themselves first — by design.

---

# PART D — VERIFY ANY OF IT

- Health: `/api/health` → `{"ok":true,"students":400}`.
- Teacher: `9000000101` / `Pass@123` → `/groups` (Staff Room; New chat works).
- Parent (child in 8 A): `9810000176` / `Pass@123` → `/groups` (the 8 A
  class group; can post; no New chat button).
- Admin: `9000000001` / `Pass@123` → `/groups` (all groups + New group).
- Bus: `9000000021` → `/groups` bounces to `/bus`.
- Notices never write bell rows: `SELECT count(*) FROM notifications WHERE
  source='groups';` stays 0 while phones buzz.
