# ⚠️ DB CONTRACT (SCHEMA v1.1 FINAL) — READ BEFORE ANY PROMPT BELOW

The database schema is FINALIZED in `00-FINAL-DB-SCHEMA.md` (Part A =
`db/schema.sql`) and already exists before this feature is built. Rules for the
AI coding tool — repeat them in every generated file's header comment:

1. NEVER run CREATE TABLE / ALTER TABLE / DROP in this feature.
2. NEVER invent tables or columns. Use ONLY the exact names below. There is NO
   MongoDB anywhere in this app — messages live in PostgreSQL.
3. If a column you need seems missing, STOP and report it — do not add it.
4. If any SQL inside the prompts below differs from this contract, THE
   CONTRACT WINS (some prompts predate schema v1.1).
5. All indexes already exist in db/schema.sql — do not create or drop indexes.

## Database connection (identical in every feature)

`.env.local`: `DATABASE_URL=postgres://school_app:<password>@localhost:5432/school`

All queries go through the existing `lib/db.js` (pg Pool, max 15) — import
`query(text, params)` and `withTransaction(fn)`. No ORM, no `new Pool` anywhere
else, parameterized queries only ($1, $2).

## Tables this feature OWNS (reads + writes)

```sql
CREATE TABLE groups (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  branch_id BIGINT NOT NULL REFERENCES branches(id),
  type TEXT NOT NULL CHECK (type IN ('class','staff','direct')),
  class_id BIGINT REFERENCES classes(id),   -- set only when type = 'class'
  name TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE group_members (
  group_id BIGINT NOT NULL REFERENCES groups(id),
  profile_id BIGINT NOT NULL REFERENCES profiles(id),
  can_message BOOLEAN NOT NULL DEFAULT false,
  is_muted BOOLEAN NOT NULL DEFAULT false,
  is_archived BOOLEAN NOT NULL DEFAULT false,
  last_read_at TIMESTAMPTZ NOT NULL DEFAULT now(),  -- unread count is DERIVED:
  PRIMARY KEY (group_id, profile_id)                -- COUNT messages newer than this.
);                                                  -- NEVER store an unread counter.

CREATE TABLE messages (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  group_id BIGINT NOT NULL REFERENCES groups(id),
  sender_id BIGINT NOT NULL REFERENCES profiles(id),
  content TEXT,
  image_url TEXT,
  is_notice BOOLEAN NOT NULL DEFAULT false,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE message_reactions (
  message_id BIGINT NOT NULL REFERENCES messages(id),
  profile_id BIGINT NOT NULL REFERENCES profiles(id),
  emoji TEXT NOT NULL,
  PRIMARY KEY (message_id, profile_id)
);
```

Invariants: 5-second polling with `?after=<lastMessageId>` (keyset, never
OFFSET); class-group membership is MANAGED BY promotions/moveStudent (file 14)
— this feature only adds/removes members for staff and direct groups.

## Tables this feature READS ONLY (exact signatures — do not modify them)

- `profiles(id, branch_id, role[admin|teacher|parent|bus], full_name, phone_number, photo_url, ...)`
- `students(id, branch_id, class_id, parent_profile_id, full_name, ..., is_active, ...)`
- `classes(id, branch_id, class_number, section)`
- `teacher_class_assignments(id, teacher_id, class_id, subject_id, is_class_teacher)`

---

# FEATURE 05 — GROUPS & COMMUNICATION (Master Prompt File)

**How to use:** Copy ONE prompt at a time, in order (0 → 4). Same stack: Next.js + PostgreSQL + raw `pg`. Reuses `lib/db.js`, `lib/auth.js` from Feature 01. (Single PostgreSQL — no MongoDB; messages live perfectly in Postgres and you keep one database to manage.)

**Files this feature will create:**

```
school-app/
├── db/schema.sql                            (Prompt 0 — adds group tables)
├── lib/repos/groupRepo.js                   (Prompts 3, 4)
├── components/groups/GroupSidebar.js        (Prompt 1)
├── components/groups/ChatWindow.js          (Prompt 1)
├── components/groups/MembersPanel.js        (Prompt 2)
├── app/groups/page.js                       (Prompt 1 — one page, role-aware)
└── app/api/groups/
    ├── route.js                             (Prompt 3)
    ├── [id]/messages/route.js               (Prompt 3)
    ├── [id]/members/route.js                (Prompt 3)
    ├── [id]/prefs/route.js                  (Prompt 3)
    └── [id]/react/route.js                  (Prompt 3)
```

---

## PROMPT 0 — Groups Schema

Copy and paste this into your AI:

> Act as an expert backend developer. Continue my Next.js + PostgreSQL school app (`lib/db.js`, `lib/auth.js`, `db/schema.sql` exist). Append to `db/schema.sql`:
>
> - `groups(id, branch_id → branches, type VARCHAR(10) CHECK (type IN ('class','staff','direct')), class_id → classes NULL, name VARCHAR(100), created_at)` — class groups link to a class-section; ONE staff group per branch; direct = 1-on-1 chats (used by the Profiles feature later).
> - `group_members(group_id → groups, profile_id → profiles, can_message BOOLEAN, is_muted BOOLEAN DEFAULT false, is_archived BOOLEAN DEFAULT false, last_read_at TIMESTAMPTZ, PRIMARY KEY(group_id, profile_id))` — unread counts are DERIVED by comparing `last_read_at` with message timestamps; do NOT store an unread_count integer that needs +1 updates on every message (write amplification).
> - `messages(id BIGSERIAL PRIMARY KEY, group_id → groups, sender_id → profiles, content TEXT, image_url TEXT, is_notice BOOLEAN DEFAULT false, created_at TIMESTAMPTZ DEFAULT now())` + index `(group_id, id DESC)` for fast "latest 50" pagination.
> - `message_reactions(message_id → messages, profile_id → profiles, emoji VARCHAR(8), PRIMARY KEY(message_id, profile_id))` — one reaction per user per message.
>
> Also write a seed/helper SQL note: when a class is created, auto-create its group; when a branch is created, auto-create its "Staff Room" group. Membership rules: class group = class teachers (can_message=true) + parents of its students (can_message=false); staff group = all teachers/admins (everyone can_message=true).
>
> *Confirmation: Unread state derives from one timestamp per member — no counter updates on every send — and message pagination rides a single composite index.*

---

## PROMPT 1 — Sidebar + Chat UI

Copy and paste this into your AI:

> Act as an expert frontend developer and UI/UX designer. Continue my Next.js school app. Build ONLY the UI (mock data).
>
> 1. **Create `components/groups/GroupSidebar.js`:**
>    - Hierarchy: clicking "Class 1" expands to its sections ("Section A", "Section B") — each section is an independent group. Staff see all their groups + "Staff Room"; parents see only their child's groups.
>    - Long-press / right-click menu (teachers & staff): **Mute** and **Archive**.
>    - Muted groups: show a small red dot for unread messages but (later) no push notifications. Archived groups: hidden inside an "Archived" folder at the bottom.
>    - Unread badge per group.
> 2. **Create `components/groups/ChatWindow.js`** (WhatsApp-style):
>    - Message bubbles with sender name, time, and reactions displayed under each bubble.
>    - **Notice messages** (`is_notice`) render as a full-width highlighted banner with an alert icon — visually impossible to miss.
>    - **Parent view in class groups:** NO input bar at all — read + react only (tap a message → emoji reaction picker).
>    - **Staff view:** full input bar — text, image attach, emoji — plus a "Mark as Notice/Reminder" toggle beside send.
>    - Infinite scroll upward loading older messages 50 at a time.
> 3. **Create `app/groups/page.js`:** two-pane layout (sidebar + chat), role-aware, mobile responsive (sidebar collapses to a drawer).
>
> *Confirmation: One page serves all roles; parents physically cannot type in class groups.*

---

## PROMPT 2 — Members Panel (privacy-critical UI)

Copy and paste this into your AI:

> Act as an expert frontend developer. Continue my Next.js school app. **Exists:** `app/groups/page.js`, `ChatWindow.js`, `GroupSidebar.js`.
>
> **Create `components/groups/MembersPanel.js`** — a "Group Info / Members" slide-out panel:
> 1. **Parent viewing:** teacher/admin members are clickable (opens their profile + "Message" button for 1-on-1 chat with staff). Other parents/students appear as plain unclickable text — no photos, no contact info, no profile links.
> 2. **Staff viewing:** every member clickable with full profile access.
> 3. The panel renders ONLY the data the API returns — never hide sensitive fields with CSS; if the API didn't send it, it can't leak.
>
> *Confirmation: Parent-to-parent privacy is absolute; UI hiding is backed by API-level stripping (next prompt).*

---

## PROMPT 3 — Groups Backend + Permission Engine

Copy and paste this into your AI:

> Act as an expert backend developer. Continue my Next.js school app. **Exists:** all group UIs, group tables in `db/schema.sql`.
>
> 1. **Create `lib/repos/groupRepo.js`:** `getUserGroups(profileId)` (with derived unread counts via `last_read_at`, plus is_muted/is_archived), `getMessages(groupId, beforeId, limit=50)`, `sendMessage`, `addReaction`, `getMembers(groupId)`, `setPrefs(groupId, profileId, {isMuted, isArchived})`, `markRead(groupId, profileId)`.
> 2. **`app/api/groups/route.js`** — GET: the caller's group hierarchy. Membership comes ONLY from `group_members` — never trust a groupId from the client without checking membership.
> 3. **`app/api/groups/[id]/messages/route.js`** — GET (paginated, marks read) + POST. **Security middleware order:** (a) requester must be a member; (b) if role='parent' — reject ANY text/image payload with 403 (parents can only react); (c) `is_notice:true` allowed only for teachers/admins.
> 4. **`app/api/groups/[id]/members/route.js`** — GET with the **privacy filter:** if requester is a parent, SELECT only `full_name` and `role` for non-staff members — phone, email, and profile IDs of other parents/students are stripped IN THE SQL, not in JS after fetching.
> 5. **`app/api/groups/[id]/react/route.js`** — POST `{messageId, emoji}`: upsert into `message_reactions` (any member, including parents).
> 6. **`app/api/groups/[id]/prefs/route.js`** — PATCH mute/archive for the caller only.
> 7. New messages delivery: the chat polls GET messages every 5 seconds while the window is open (simple, low-CPU at this scale). Structure the code so polling can be swapped for SSE later without UI changes.
>
> *Confirmation: Role checks and privacy stripping happen in SQL/server — a parent can never send text or read another parent's contact info, even with hand-crafted API calls.*

---

## PROMPT 4 — Notices & Push Notifications

Copy and paste this into your AI:

> Act as an expert backend developer. Continue my Next.js school app. **Exists:** groups backend, `device_tokens` table (from the Bus feature), `web-push` setup (from the bus alarm worker).
>
> Extend `sendMessage` in `lib/repos/groupRepo.js` and the POST messages route:
> 1. Normal message: no push (users see unread badges on next poll — zero push cost for chatter).
> 2. `is_notice: true`: after saving, fetch the group's member tokens and send a high-priority web-push — title "📢 Notice — [Group Name]", body = first 100 chars. **Notices bypass mute** (mute only silences normal chatter). Send pushes in batches of 100, fire-and-forget, AFTER the API response is returned (never block the sender's request on push delivery).
>
> *Confirmation: Pushes are reserved for notices only — attention-grabbing when it matters, near-zero server load the rest of the time.*

---

## NOTES — decisions & corrections

1. **MongoDB dropped** (as agreed in our schema review) — groups/messages live in PostgreSQL. One DB = less RAM, one backup, real joins to classes/students.
2. **Waste removed:** stored `unread_count` counters (your original Mongo schema). Incrementing a counter for every member on every message is heavy write amplification; one `last_read_at` timestamp per member gives the same badge for free.
3. **Clarified from your notes:** in the staff group you wrote "anyone can send" and also "administration can only send" — I built it as **all staff can message in Staff Room**; if you want an admin-only announcements group, create a second staff-type group later (schema already supports it).
4. **Added:** `direct` group type now — the 1-on-1 parent→teacher and admin inbox chats (Profiles/User-Management feature) will reuse this exact table + APIs with zero schema changes.
5. **Polling over WebSockets for v1** — at your scale a 5-second poll is cheap, cannot crash, and works on any ₹400/month VPS. Swap to SSE/WebSocket only if chat becomes heavy.
