# ⚠️ DB CONTRACT (SCHEMA v1.1 FINAL) — READ BEFORE ANY PROMPT BELOW

The database schema is FINALIZED in `00-FINAL-DB-SCHEMA.md` (Part A =
`db/schema.sql`) and already exists before this feature is built. Rules for the
AI coding tool — repeat them in every generated file's header comment:

1. NEVER run CREATE TABLE / ALTER TABLE / DROP in this feature.
2. NEVER invent tables or columns. Use ONLY the exact names below.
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
CREATE TABLE post_folders (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  branch_id BIGINT NOT NULL REFERENCES branches(id),
  name TEXT NOT NULL,
  created_by BIGINT NOT NULL REFERENCES profiles(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (branch_id, name)
);

CREATE TABLE posts (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  branch_id BIGINT NOT NULL REFERENCES branches(id),
  folder_id BIGINT REFERENCES post_folders(id),
  author_id BIGINT NOT NULL REFERENCES profiles(id),
  description TEXT NOT NULL DEFAULT '',
  image_path TEXT,                          -- file path on disk; NEVER image bytes in the DB
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ
);

CREATE TABLE post_reactions (
  post_id BIGINT NOT NULL REFERENCES posts(id),
  profile_id BIGINT NOT NULL REFERENCES profiles(id),
  reaction TEXT NOT NULL CHECK (reaction IN ('like','celebrate','heart')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (post_id, profile_id)         -- one reaction per person; change = UPSERT
);
```

Invariants: images go through `lib/uploads.js` (sharp → WebP, max 1600px, q80)
under `public/uploads/posts/<year>/<month>/`; DB stores only image_path. Feed =
keyset pagination on (branch_id, created_at DESC) — never OFFSET. Delete is
HARD delete (DB row + disk file, same request), audited via `lib/audit.js`
('post.delete').

## Tables this feature READS ONLY (exact signatures — do not modify them)

- `profiles(id, branch_id, role[admin|teacher|parent|bus], full_name, photo_url, ...)`

---

# FEATURE 12 — SCHOOL POSTS & GALLERIES (Master Prompt File)

**How to use this file:** Copy ONE prompt at a time, in order, into your AI coding tool. Wait for it to finish and confirm before moving on.

**Stack (never let the AI change this):** Next.js App Router (JavaScript), PostgreSQL with raw `pg` (NO Prisma, NO Supabase). Reuses `lib/db.js`, `lib/auth.js`, `lib/repos/` from Feature 01 Prompt 0. Image processing uses the free `sharp` npm package. Images are stored on the server DISK, with only the file path saved in PostgreSQL.

**Files this feature creates:**

```
school-app/
├── app/
│   ├── posts/
│   │   ├── page.js                     # Feed (parents + faculty + admin)
│   │   └── admin/page.js               # Admin: composer + history manager
│   └── api/
│       └── posts/
│           ├── route.js                # GET feed / POST create (multipart)
│           ├── folders/route.js        # GET list / POST create folder
│           └── [id]/
│               ├── route.js            # PUT edit / DELETE remove
│               └── react/route.js      # PUT toggle reaction
├── components/
│   └── posts/
│       ├── PostCard.js                 # One feed card
│       ├── FolderBar.js                # Horizontal category filter bar
│       ├── ReactionBar.js              # Like / Celebrate / Heart
│       ├── PostComposer.js             # Admin creation card
│       └── HistoryGrid.js              # Admin grid with Modify/Delete
├── lib/
│   ├── uploads.js                      # Save/compress/delete image files
│   └── repos/postRepo.js
├── public/uploads/posts/               # Image storage directory (gitignored)
└── db/schema.sql                       # (append tables below)
```

---

## PROMPT 1 — Schema + image pipeline + repository

> You are an expert PostgreSQL + Node.js engineer on my school app (raw `pg`, pool in `lib/db.js`; existing `branches`, `profiles`).
>
> **Task 1 — Append to `db/schema.sql`:**
>
> ```sql
> CREATE TABLE post_folders (
>   id BIGSERIAL PRIMARY KEY,
>   branch_id BIGINT NOT NULL REFERENCES branches(id),
>   name TEXT NOT NULL,                        -- e.g. 'Fests 2026', 'Placements', 'Achievers'
>   created_by BIGINT NOT NULL REFERENCES profiles(id),
>   created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
>   UNIQUE (branch_id, name)
> );
>
> CREATE TABLE posts (
>   id BIGSERIAL PRIMARY KEY,
>   branch_id BIGINT NOT NULL REFERENCES branches(id),
>   folder_id BIGINT REFERENCES post_folders(id),   -- null = uncategorized
>   author_id BIGINT NOT NULL REFERENCES profiles(id),
>   description TEXT NOT NULL DEFAULT '',
>   image_path TEXT,                           -- e.g. '/uploads/posts/2026/07/abc123.webp'
>   created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
>   updated_at TIMESTAMPTZ
> );
> CREATE INDEX idx_posts_feed ON posts(branch_id, created_at DESC);
>
> CREATE TABLE post_reactions (
>   post_id BIGINT NOT NULL REFERENCES posts(id) ON DELETE CASCADE,
>   profile_id BIGINT NOT NULL REFERENCES profiles(id),
>   reaction TEXT NOT NULL CHECK (reaction IN ('like','celebrate','heart')),
>   created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
>   PRIMARY KEY (post_id, profile_id)          -- one reaction per user per post; changing = update
> );
> ```
>
> Images are stored ON DISK, never as blobs inside PostgreSQL — only `image_path` goes in the DB.
>
> **Task 2 — Create `lib/uploads.js`** using `sharp`:
> 1. `savePostImage(buffer, mimeType)` — validate the mime type is jpeg/png/webp and size ≤ 8 MB; resize to max 1600px width; convert to WebP quality 80 (typically 5–10x smaller — this is what keeps your disk and bandwidth cheap); save under `public/uploads/posts/<year>/<month>/<random-16-hex>.webp` (create directories as needed); return the public path.
> 2. `deletePostImage(imagePath)` — unlink the file, ignore missing-file errors.
>
> **Task 3 — Create `lib/repos/postRepo.js`:**
> 1. `listFolders(branchId)` (with post counts via LEFT JOIN) and `createFolder(branchId, name, createdBy)`.
> 2. `listFeed(branchId, { folderId, limit = 10, before })` — newest first, keyset pagination on `created_at`; each row joined with author name/photo, folder name, per-reaction counts, and the requesting user's own reaction (pass `profileId` as a param).
> 3. `createPost({ branchId, folderId, authorId, description, imagePath })`.
> 4. `updatePost(id, branchId, { description, folderId })` — sets `updated_at = now()`.
> 5. `deletePost(id, branchId)` — returns the deleted row's `image_path` so the API can remove the file after commit.
> 6. `setReaction(postId, profileId, reaction)` — UPSERT (`ON CONFLICT (post_id, profile_id) DO UPDATE`); `clearReaction(postId, profileId)`.
>
> *Confirmation: show me `lib/uploads.js` and the repo; confirm images are compressed to WebP on disk and the feed query returns reaction counts + my reaction in one query.*

---

## PROMPT 2 — Feed UI (parents & faculty & admin)

> You are an expert frontend developer and UI/UX designer on my Next.js school app. Build the posts feed at `app/posts/page.js` (sidebar item "Posts" for ALL roles) with a clean, modern Instagram/LinkedIn-style card layout.
>
> 1. **`FolderBar.js`:** a horizontally scrollable chip bar at the top: `[All]` first, then the branch's folders from `GET /api/posts/folders` (e.g. `[Fests 2026] [Placements] [Achievers]`). The active chip is filled; tapping a chip re-fetches the feed filtered instantly (`?folder_id=X`).
> 2. **`PostCard.js`:** each card shows — author avatar + name, relative time ("3h ago", plus "· edited" when `updated_at` exists), folder chip; a full-width image box (lazy-loaded `<img loading="lazy">`, fixed aspect-ratio container with a soft skeleton while loading; posts without images show text only); a description block below (clamp to 3 lines with a "more" expander).
> 3. **`ReactionBar.js`:** three Facebook-style reaction buttons — 👍 Like, 🎉 Celebrate, ❤️ Heart — each with its live count. Tapping sets my reaction (optimistic UI, `PUT /api/posts/[id]/react`); tapping my current reaction again clears it; tapping a different one switches it. My active reaction is highlighted.
> 4. **Feed behavior:** loads `GET /api/posts` with infinite scroll using the `before` cursor. Pull-to-refresh feel on mobile (a refresh button is fine). Empty state: "No posts yet".
> 5. The feed is identical for parents, teachers, and admins — read + react only. No comments in v1.
>
> *Confirmation: an engaging card feed with instant folder filtering, lazy compressed images, and one-per-user toggleable reactions.*

---

## PROMPT 3 — Admin composer + history manager UI

> You are an expert frontend developer. Build the admin content manager at `app/posts/admin/page.js` (admin-only sidebar item "Manage Posts") with two tabs: **Create** and **History**.
>
> **Create tab — `PostComposer.js`:**
> 1. A card with: an image uploader (drag-and-drop zone + file picker; accept jpeg/png/webp; client-side preview with a remove button; show file size and reject > 8 MB with a friendly error), a description textarea (max 2000 chars with counter), and a "Post Folder" dropdown (existing folders + a "+ New folder…" option that opens a small inline input and creates it via `POST /api/posts/folders`).
> 2. A "Publish Post" button — disabled until there is a description OR an image. Submits as `multipart/form-data` to `POST /api/posts` with an upload progress bar. Success: toast + reset.
>
> **History tab — `HistoryGrid.js`:**
> 1. A responsive thumbnail grid of ALL the branch's posts, newest first (reuse the feed API with a larger page size), each tile showing the image (or a text snippet tile), folder chip, date, and reaction total.
> 2. Each tile has a visible **"Modify"** button — opens a modal to edit the description and change the folder (image itself is not replaceable in v1; delete + repost instead), saving via `PUT /api/posts/[id]`.
> 3. And a red **"Delete"** button — confirm dialog ("This permanently deletes the post and its image. Continue?") then `DELETE /api/posts/[id]`, removing the tile with a fade.
>
> *Confirmation: a robust two-tab manager — composer with preview/progress and inline folder creation, plus a chronological history grid with modify and hard-delete.*

---

## PROMPT 4 — Backend APIs

> You are an expert backend developer on my Next.js App Router app. `lib/uploads.js` and `lib/repos/postRepo.js` exist. Build:
>
> 1. **GET /api/posts** (any authenticated user): paginated feed for the session user's branch, optional `folder_id` filter (validate the folder belongs to the branch), passes the session profile id so each post includes `myReaction`.
> 2. **POST /api/posts** (admin only via `requireRole`): parse `multipart/form-data` (use `request.formData()`); validate description length ≤ 2000 and that at least one of image/description exists; if an image is present, run it through `savePostImage`; insert via `createPost`. Return the created post. If the DB insert fails AFTER the file was saved, delete the orphan file before returning the error.
> 3. **POST /api/posts/folders** (admin only): validate non-empty unique name (return 409 "Folder already exists" on the unique constraint); **GET** returns the branch's folders with counts.
> 4. **PUT /api/posts/[id]** (admin only): update description/folder, branch-scoped (`WHERE id = $1 AND branch_id = $2` — 404 if no row).
> 5. **DELETE /api/posts/[id]** (admin only): delete the row (reactions cascade), then `deletePostImage` on the returned path. Order matters: DB first, file second — a leftover file is harmless, a dangling DB row is not.
> 6. **PUT /api/posts/[id]/react** (any authenticated user): body `{ reaction: 'like'|'celebrate'|'heart'|null }` — null clears, otherwise UPSERT. Validate the post belongs to the user's branch.
>
> *Confirmation: multipart uploads compressed to WebP with orphan-file cleanup, branch-scoped admin mutations, cascade-safe hard delete, and toggleable reactions.*

---

## NOTES — decisions & corrections I made (read this!)

1. **"Images stored permanently in the db" — corrected to disk storage.** Storing image bytes inside PostgreSQL bloats the database, wrecks backups, and makes every feed query heavy. The standard (and cheap) design is: compressed file on disk, path in the DB. "Permanent" is satisfied — files live in `public/uploads/` until an admin deletes the post. When you deploy, put this folder on a persistent volume and include it in backups.
2. **Automatic WebP compression added (big cost saver you didn't ask for).** Phone photos are 3–8 MB; parents scrolling a feed of those would burn your VPS bandwidth. `sharp` resizing to 1600px WebP makes each image ~150–300 KB with no visible quality loss — roughly 10–20x cheaper per scroll.
3. **Mentions cut from v1.** Your enhancement file says "mentions" like Instagram — that needs user tagging, permission checks, and notifications for a feature parents mostly just read. Reactions give you the engagement signal at 5% of the code. Easy to add later on top of `lib/notify.js`.
4. **One reaction per user per post** (like Facebook) — enforced by the primary key, toggle/switch semantics in the API. Your file didn't specify; unlimited reactions would make counts meaningless.
5. **Delete is a hard delete** (your requirement: "permanently remove") — DB row first, image file second, reactions cascade automatically. There is no undo; the UI confirm dialog says so.
6. **Feed pagination is keyset (`before` cursor), not OFFSET** — same pattern as notifications; stays fast no matter how many posts accumulate over years.
7. **Image editing is delete-and-repost in v1** — replacing an image in-place adds upload complexity to the Modify modal for a rare action. Description and folder edits are in-place.
