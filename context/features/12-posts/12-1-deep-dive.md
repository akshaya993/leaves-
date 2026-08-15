# Feature 12 — Posts & Galleries — Deep Dive

The long reference, same shape as the other features' deep dives. Per file:
plain-English purpose, **UI** / **logic** / **data**, imports and why, who
imports it, edge cases. WHY lives in `12-0-decisions.md`; WHERE the photos
live (and how to move them) lives in `context/storage-guide.md`.

---

# PART A — THE BIG PICTURE

```
ANY SIGNED-IN ROLE                    ADMIN
app/posts/page.js                   app/posts/admin/page.js
  -> PostsFeed.js                     -> AdminPostsManager.js (tabs)
       PostCard / FolderBar/               PostComposer.js / HistoryGrid.js
       ReactionBar / comments              |
        |  GET /api/posts (keyset)         |  POST /api/posts (multipart+XHR progress)
        |  PUT .../react                   |  PUT/DELETE /api/posts/[id]
        |  GET/POST/DELETE .../comments    |  GET/POST /api/posts/folders
        v                                  v
   lib/repos/postRepo.js ........... every SQL statement
   lib/uploads.js .................. the only file that touches image bytes
        |
        v
PostgreSQL: posts · post_folders · post_reactions · post_comments (008)
Disk: images-storage/posts/<year>/<month>/<16hex>.webp (gitignored, auth-served)
```

The golden rules:
1. Bytes on disk, paths in the DB — never image bytes in a table.
2. Nothing in `public/` for user content; every image answer passes a session
   check first.
3. Feed and comments page by keyset on the id — never OFFSET.
4. Only admins write posts; everyone reads + reacts + comments.
5. Delete is hard delete: row first, file second, audit row always.

---

# PART B — THE FILES

## B1. `db/migrations/008_post_comments.sql` — DATA (the only DDL)

One owner-approved table (`post_comments`) + one keyset index. Re-runnable.

## B2. `lib/postConstants.js` — LOGIC (shared, zero imports)

`REACTIONS` / `REACTION_OPTIONS` (like/celebrate/heart with emoji),
`DESCRIPTION_MAX` (2000), `COMMENT_MAX` (500), `IMAGE_MAX_BYTES` (8 MB),
`FEED_PAGE` (10), `COMMENTS_PAGE` (50), and `relativeTime()` ("3h ago") —
shared by the feed card and the history grid so they can never drift.

## B3. `lib/uploads.js` — LOGIC/DATA (server-only: node:fs + sharp)

**Imported by:** `app/api/posts/route.js` (create), `app/api/posts/[id]/route.js`
(delete), `app/api/posts/image/route.js` (serve). Never a client component.
**Serves:** `savePostImage(buffer, mimeType)` (mime allowlist → sharp
rotate/resize-1600/WebP-q80 → random 16-hex filename under
`images-storage/posts/<year>/<month>/`; returns the relative stored path) ·
`readPostImage(storedPath)` (strict shape regex + resolve-inside-root proof)
· `deletePostImage(storedPath)` (missing file is not an error).
**The one constant:** `STORAGE_ROOT` — the storage guide documents how to
move it.

## B4. `lib/repos/postRepo.js` — DATA (every SQL statement)

**Imports:** `query` from `@/lib/db`. Nothing else.
**Imported by:** the six post routes + the two pages.

- `listFolders(branchId)` (with live post counts) · `createFolder` (unique
  name per branch; the 23505 violation becomes a friendly 409).
- `listFeed(branchId, {folderId, limit, before, profileId})` — ONE query per
  feed page: author name/role/photo, folder name, per-reaction counts as one
  JSON object, MY reaction, and the comment count. Keyset `p.id < before`.
- `createPost` / `updatePost` (stamps `updated_at`; description + folder
  only) / `deletePost` (returns `image_path` so the route can remove the file
  after the commit; reactions + comments cascade).
- `getPostInBranch(postId, branchId)` — the guard every post-scoped route
  passes through.
- `setReaction` (upsert) / `clearReaction` (delete).
- `listComments(postId, {after, limit})` (oldest first) · `addComment` ·
  `deleteComment` (the author or any admin, branch-scoped through the post).

**Errors:** `PostError(message, status)` — the shared catch-by-name pattern.

## B5. The API routes — LOGIC (write doors)

All: `requireActiveApiSession()` → `requireRole` → validate → repo →
`{ok, data|error}`. Branch always from the session.

| Route | Methods + roles | What it does |
| --- | --- | --- |
| `posts/route.js` | GET all roles / POST admin | the keyset feed (`?folder_id=` validated to the branch, `?before=`, `?limit=` clamped to 50) / create from multipart or JSON; at least description or image; orphan-file cleanup if the DB write fails after a save |
| `posts/folders/route.js` | GET all roles / POST admin | folder chips with counts / create (duplicate → 409) |
| `posts/[id]/route.js` | PUT / DELETE — admin | edit description/folder (stamps updated_at) / HARD delete: row first, file second, `post.delete` audit row always |
| `posts/[id]/react/route.js` | PUT — all roles | `{reaction: like|celebrate|heart|null}` — null clears, a value upserts |
| `posts/[id]/comments/route.js` | GET all roles / POST all roles / DELETE author-or-admin | the comment list (keyset `?after=`) / write one / remove one |
| `posts/image/route.js` | GET — any signed-in session | streams one WebP from the storage root; 401 signed-out, 400 bad path, 404 missing |

## B6. The pages and components — UI

| File | Type | Job |
| --- | --- | --- |
| `app/posts/page.js` | server | the shared feed for every role; first page + folders via repo reads; BackLink to the caller's role home |
| `app/posts/admin/page.js` | server | the manager shell (folders + first 50 posts) |
| `components/posts/PostsFeed.js` | client | owns the list state: folder filter chips, load-older (keyset), refresh button, empty state |
| `components/posts/PostCard.js` | client | one card: author line (avatar = profile photo or initials), relative time + "edited", folder chip, lazy image via the auth route, 3-line clamp + "more", ReactionBar, the expandable comment section (list + write + author/admin delete) |
| `components/posts/FolderBar.js` | client | the horizontal chip bar (All + folders with counts) |
| `components/posts/ReactionBar.js` | client | the three reactions with live counts; optimistic tap with rollback |
| `components/posts/PostComposer.js` | client | admin's create card: drag-drop image with preview + size/type guards, description + counter, folder dropdown + inline new-folder creator, XHR upload progress bar |
| `components/posts/HistoryGrid.js` | client | the thumbnail grid with Modify (description + folder modal) and Delete (exact-wording confirm, tile fades out) |
| `components/posts/AdminPostsManager.js` | client | the Create/History tab root (the house's single-state-owner pattern) |

## B7. Existing files touched

- `proxy.js` — `/posts/admin` (admin) BEFORE `/posts` (all four roles); the
  first-match lesson from the bus gates.
- `app/admin/page.js`, `app/parent/page.js`, `app/teacher/page.js`,
  `app/bus/page.js` — one Posts card each (admin's points at
  `/posts/admin`; the rest at `/posts`).
- `next.config.mjs` — `sharp` added to `serverExternalPackages`.
- `.gitignore` — `/images-storage` added.
- `package.json` / `package-lock.json` — sharp.

## B8. Reused, not rebuilt

`lib/guard.js` · `lib/auth.js` · `lib/audit.js` (`post.delete` was already in
the action list) · the native-multipart pattern from groups · the auth-served
file-route pattern from groups · BackLink + `.card/.pill/.cta/.field/
.label-micro` · the keyset pattern from the notifications bell · the
catch-by-name error classes from every prior feature.

---

# PART C — VERIFY ANY OF IT

- Health: `/api/health` → `{"ok":true,"students":400}`.
- Feed: parent `9810000176` / teacher `9000000101` / bus `9000000021` /
  `Pass@123` → `/posts` (read + react + comment).
- Admin: `9000000001` / `Pass@123` → `/posts/admin` (Create + History).
- Parent on `/posts/admin` → bounced home.
- Storage proof: `images-storage/posts/<year>/<month>/` holds small WebP
  files; a deleted post's file is gone; a signed-out request to
  `/api/posts/image?path=…` answers 401.
