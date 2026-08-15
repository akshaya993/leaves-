# Feature 12 — School Posts & Galleries — Decisions

Status: **DONE — fully tested 2026-08-15** (build clean, lint 0 errors, image
pipeline verified end-to-end). Read this before touching posts, the
`post_folders`/`posts`/`post_reactions`/`post_comments` tables, any
`/posts*` route, or `lib/uploads.js`.

If anything here conflicts with `12-POSTS-master-prompts (1).md`, THIS FILE
WINS — every rule below was locked with the product owner.

---

## 1. Database — one approved migration

The three post tables already existed in the frozen schema. The owner added
comments to v1 ("they can like or comment"), which needed one table:

**`db/migrations/008_post_comments.sql`** — `post_comments(id, post_id →
posts ON DELETE CASCADE, profile_id → profiles, body, created_at)` +
`idx_post_comments_post (post_id, id)`. Nothing else. No other DDL.

## 2. Locked owner decisions

| Question | Decision |
| --- | --- |
| sharp | **Installed** (^0.35.3, the non-vulnerable line), WITHOUT the Next.js upgrade. The advisory concerns the old sharp bundled inside Next's own deps (never executed by our code); the Next upgrade stays on the pre-production checklist. `next.config.mjs` gained `sharp` in `serverExternalPackages` (the pdfkit lesson: native packages must stay external or they 500). |
| Photo storage | **Disk, in project-root `images-storage/`**, NOT `public/`. Served ONLY through the session-checked `/api/posts/image` route. The full standalone explanation + how to relocate storage later lives in `context/storage-guide.md` (the owner demanded that document). |
| Videos | **Images only in v1.** |
| Notifications on new posts | **NONE** (no bell, no push — the feed is quiet). |
| Who can write | **Admin only** posts/edits/deletes. Everyone signed in (incl. bus) reads + reacts + comments. |
| Comments | **In v1** (owner chose): any signed-in role writes one; the author or any admin deletes one (moderation); no editing, no replies-to-replies in v1. |

## 3. Key implementation decisions

- **Feed pagination is keyset on the post `id`** (monotonic), NOT on
  `created_at` as the master file wrote — two posts can share a timestamp; an
  id cannot. Same pattern as the notifications bell.
- **Upload progress** in the composer uses `XMLHttpRequest` (fetch reports no
  upload progress — the progress bar is the only reason XHR appears).
- **Multipart** uploads ride Next's native `request.formData()` (no package).
- **Orphan cleanup:** the create route saves the image AFTER validation and
  deletes the file if the DB insert then fails; delete removes the DB row
  first and the file second. Verified: a deleted post's file vanished from
  disk.
- **sharp corrupt-file guard:** a file that fails decode is rejected
  "That file is not a readable image" (proven in testing with a fake PNG).
- **Reactions:** one per person per post (the PK), toggle/switch/clear,
  optimistic UI with rollback on failure.
- Comments on a post render oldest-first, keyset `?after=`. Comment counts
  ride the feed query (one query, no N+1).
- **`images-storage/` and `uploads/` are gitignored**; backups must include
  them (the guide says so).
- The prompt's `public/uploads/` note in `.gitignore` stays for feature 12's
  ORIGINAL plan, but the owner overrode the location: `images-storage/` is
  the real root.

## 4. What this feature owes later features

1. **Feature 11 (profiles):** `profiles.photo_url` renders as the avatar when
   a profile photo exists (initials otherwise, today).
2. **Replies to comments / comment editing:** deliberately out of v1.
3. **Videos:** a future design (transcoding/streaming), not bolted on.
4. **The Next 16.3.0 upgrade** remains on the pre-production checklist (the
   advisories inside Next's own dependency tree clear there).

## 5. Test evidence (all live, 2026-08-15)

- Migration 008: table + index created, 0 rows.
- Feed: 3 seeded posts with authors/folders/reaction counts/comment counts;
  parent + teacher + bus read it; the parent and teacher POST attempts → 403.
- Image pipeline: an 81.9 KB PNG uploaded as admin → 17.8 KB WebP on disk at
  `images-storage/posts/2026/08/<hex>.webp`; served to a signed-in member
  (200, `image/webp`); a signed-out stranger → 401; a traversal attempt →
  400; deleting the post removed the file from disk (orphan cleanup proven).
- Folders: list with live counts; create; duplicate name → 409.
- Reactions: like → switch to heart → unknown reaction 400 → clear.
- Comments: parent + teacher write; empty → 400; parent deleting a teacher's
  comment → 404; author deletes own → 200; admin moderates another's → 200.
- Edit: description + folder change (PUT) stamps `updated_at`; post in a
  foreign state → 404.
- Regression: `/api/health` → `{"ok":true,"students":400}`; leaves, marks,
  timetable, attendance, fees, complaints, groups pages all 200; `npm run
  lint` 0 errors; `npm run build` clean (8 posts routes).
