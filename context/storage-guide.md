# STORAGE GUIDE — where images and files live, and how to move them

A standalone reference. Read this when you want to know where the photos are,
why they are there, or how to move storage somewhere else (another disk, a
mounted volume, or object storage like S3/MinIO later). Nothing here requires
code changes to READ; the "how to move" section is for the day you need it.

---

## PART A — In plain English

**Photos are files, and files do not belong in a database.** When a teacher
uploads a photo, the app shrinks it (big phone photos become small web-ready
ones), writes it to a folder on the server's disk, and writes down only the
photo's ADDRESS in the database — like a filing cabinet that stores index
cards saying "the photo of the sports day is in drawer 2026/08, file
a1b2c3...webp".

**Who may look at a photo? Only signed-in users.** The photo folder is NOT
inside the app's public area. When the app shows a photo, it does not link to
a public file — it asks a guarded door (`/api/posts/image` for posts,
`/api/groups/file` for chat attachments) that checks "are you signed in?"
(and for chat: "are you a member of that group?") before handing the file
over. A photo link forwarded to a stranger opens nothing.

**Why the shrinking matters:** a phone photo is 3–8 MB; after shrinking it is
about 0.15–0.3 MB with no visible quality loss. On a school VPS that means
the feed loads fast and the monthly bandwidth bill stays tiny.

## PART B — The two storage roots on disk

| Folder (project root) | What lives there | Served by | Who can open |
| --- | --- | --- | --- |
| `images-storage/posts/<year>/<month>/` | Post photos, resized to WebP | `/api/posts/image?path=…` | any signed-in role |
| `uploads/groups/<groupId>/` | Chat attachments (images + PDFs, stored as-is) | `/api/groups/file?path=…` | members of that group only |

Both are gitignored — files never enter git, and deploys never wipe them.
**Backups must include these two folders** (the database backup alone does
not contain the photos).

Filenames are random (16-hex for posts, UUIDs for chat). The original
filename never becomes a path on disk, so nobody can overwrite or guess
another file.

## PART C — The technical map

- **Post images** are written by exactly ONE file: `lib/uploads.js`
  (`savePostImage` compresses with sharp — max 1600 px wide, WebP q80;
  `readPostImage` and `deletePostImage` validate the path shape
  `YYYY/MM/<16hex>.webp` and prove the resolved path stays inside the root).
  Served by exactly ONE route: `app/api/posts/image/route.js` (any signed-in
  session; `Cache-Control: private`).
- **Chat attachments** are written by `lib/chatUploads.js` and served by
  `app/api/groups/file/route.js` (session + group membership).
- The posts table stores only `image_path` (the relative stored path). The
  chat's `messages.image_url` stores the same kind of relative path.
- Hard-deleting a post removes the DB row first and the file second
  (`lib/uploads.js deletePostImage`) — a leftover file is harmless, a
  dangling row is not.

## PART D — Moving storage to another location (the day you need it)

Everything funnels through one constant + one route per feature, so a move
is small and safe:

1. **Move the folder** (e.g. to a mounted volume `D:\school-media\posts`):
   - Change `STORAGE_ROOT` in `lib/uploads.js` to the new absolute path.
   - Move the existing `images-storage/posts/` folder contents there.
   - Nothing else changes — the DB stores paths RELATIVE to the root
     (`2026/08/…​.webp`), so no data migration is needed.
   - Restart the server. Verify one old photo still loads in the feed.
2. **Move chat files the same way:** `UPLOAD_ROOT` in `lib/chatUploads.js`.
3. **Move to object storage (S3/MinIO) later:** replace the bodies of
   `savePostImage` / `readPostImage` / `deletePostImage` (S3 put/get/delete
   behind the same function names and the same stored-path shape). The
   routes, the feed and the database do not change. Do it as a deliberate
   task with its own test pass — never mid-feature.

## PART E — Rules that keep this safe

1. Never store file bytes in the database (blobs bloat backups and slow every
   feed query).
2. Never serve user files from `public/` — that folder answers strangers.
3. Never let an uploaded filename become a path on disk.
4. Validate the mime type AND re-encode (sharp). A file that fails sharp's
   decode is rejected as unreadable (proven in testing).
5. Size caps: 8 MB in for post photos (compressed after), 5 MB for chat
   attachments.
