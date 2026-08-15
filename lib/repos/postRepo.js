// lib/repos/postRepo.js
// -----------------------------------------------------------------------------
// EVERY SQL STATEMENT FOR POSTS LIVES IN THIS FILE.
//
// DB CONTRACT: post_folders, posts and post_reactions already exist in the
// frozen db/schema.sql. db/migrations/008_post_comments.sql added
// post_comments (owner-approved, for comments in v1). NO DDL IN THIS FILE.
//
// INVARIANTS (from the feature contract + the owner's locked rules):
//   - feed pagination is KEYSET on the post id (monotonic), never OFFSET and
//     never on created_at (two posts can share a timestamp; an id cannot)
//   - image bytes are never in the DB - image_path only
//   - delete is a HARD delete (row first, file second, reactions/comments
//     cascade) and it is audited ('post.delete')
//   - only admins write posts; everyone signed in can read and react/comment
// -----------------------------------------------------------------------------

import { query } from "@/lib/db";

/** Same shape as the other features' errors - routes catch by name. */
export class PostError extends Error {
  constructor(message, status) {
    super(message);
    this.name = "PostError";
    this.status = status;
  }
}

function toNumber(value) {
  return Number(value);
}

// =============================================================================
// FOLDERS
// =============================================================================

/** The branch's folders with live post counts (drives the filter chips). */
export async function listFolders(branchId) {
  const { rows } = await query(
    `SELECT f.id, f.name,
            (SELECT count(*)::int FROM posts p WHERE p.folder_id = f.id) AS "postCount"
       FROM post_folders f
      WHERE f.branch_id = $1
      ORDER BY f.name`,
    [branchId]
  );
  return rows.map((row) => ({ ...row, id: toNumber(row.id) }));
}

/** Create a folder. A duplicate name in the branch is a friendly 409. */
export async function createFolder(branchId, name, createdBy) {
  try {
    const { rows } = await query(
      `INSERT INTO post_folders (branch_id, name, created_by)
       VALUES ($1, $2, $3)
       RETURNING id`,
      [branchId, name, createdBy]
    );
    return { id: toNumber(rows[0].id) };
  } catch (err) {
    if (err.code === "23505") {
      throw new PostError("Folder already exists", 409);
    }
    throw err;
  }
}

// =============================================================================
// THE FEED (keyset on the monotonic post id - never OFFSET, never created_at)
// =============================================================================

/**
 * One page of the branch's feed, newest first. Each post carries the author's
 * name/role/photo, its folder name, per-reaction counts (one JSON object),
 * the CALLER's own reaction, and its comment count - all in ONE query.
 */
export async function listFeed(branchId, { folderId = null, limit = 10, before = null, profileId }) {
  const clauses = ["p.branch_id = $1"];
  const params = [branchId];

  if (folderId !== null) {
    params.push(folderId);
    clauses.push(`p.folder_id = $${params.length}`);
  }
  if (before !== null) {
    params.push(before);
    clauses.push(`p.id < $${params.length}`);
  }
  params.push(profileId);
  const profileParam = params.length;
  params.push(limit);
  const limitParam = params.length;

  const { rows } = await query(
    `SELECT p.id,
            p.description,
            p.image_path AS "imagePath",
            p.created_at AS "createdAt",
            p.updated_at AS "updatedAt",
            a.full_name AS "authorName",
            a.role      AS "authorRole",
            a.photo_url AS "authorPhoto",
            f.id        AS "folderId",
            f.name      AS "folderName",
            (SELECT COALESCE(json_object_agg(ra.reaction, ra.cnt), '{}'::json)
               FROM (SELECT reaction, count(*)::int AS cnt
                       FROM post_reactions WHERE post_id = p.id GROUP BY reaction) ra
            ) AS "reactions",
            (SELECT reaction FROM post_reactions
              WHERE post_id = p.id AND profile_id = $${profileParam}) AS "myReaction",
            (SELECT count(*)::int FROM post_comments c WHERE c.post_id = p.id) AS "commentCount"
       FROM posts p
       JOIN profiles a ON a.id = p.author_id
       LEFT JOIN post_folders f ON f.id = p.folder_id
      WHERE ${clauses.join(" AND ")}
      ORDER BY p.id DESC
      LIMIT $${limitParam}`,
    params
  );

  return rows.map((row) => ({
    ...row,
    id: toNumber(row.id),
    folderId: row.folderId === null ? null : toNumber(row.folderId),
    reactions: row.reactions ?? {},
    commentCount: toNumber(row.commentCount),
  }));
}

/** Insert one post. Returns its id (the route returns the full new row). */
export async function createPost({ branchId, folderId, authorId, description, imagePath }) {
  const { rows } = await query(
    `INSERT INTO posts (branch_id, folder_id, author_id, description, image_path)
     VALUES ($1, $2, $3, $4, $5)
     RETURNING id, created_at AS "createdAt"`,
    [branchId, folderId, authorId, description, imagePath]
  );
  return { id: toNumber(rows[0].id), createdAt: rows[0].createdAt };
}

/**
 * Edit a post's description and/or folder (in v1 the image itself is never
 * replaced - delete + repost instead). Branch-scoped: a foreign id is a 404.
 */
export async function updatePost(id, branchId, { description, folderId }) {
  const sets = ["updated_at = now()"];
  const params = [id, branchId];
  if (description !== undefined) {
    params.push(description);
    sets.push(`description = $${params.length}`);
  }
  if (folderId !== undefined) {
    params.push(folderId);
    sets.push(`folder_id = $${params.length}`);
  }
  const { rows } = await query(
    `UPDATE posts SET ${sets.join(", ")}
      WHERE id = $1 AND branch_id = $2
      RETURNING id`,
    params
  );
  if (!rows[0]) throw new PostError("Post not found", 404);
  return { id: toNumber(rows[0].id) };
}

/**
 * HARD delete. Returns the deleted row's image_path so the route can remove
 * the file AFTER the commit (reactions and comments cascade in the DB).
 */
export async function deletePost(id, branchId) {
  const { rows } = await query(
    `DELETE FROM posts WHERE id = $1 AND branch_id = $2
     RETURNING image_path AS "imagePath"`,
    [id, branchId]
  );
  if (!rows[0]) throw new PostError("Post not found", 404);
  return { imagePath: rows[0].imagePath ?? null };
}

/** Existence + ownership guard for react/comment routes. */
export async function getPostInBranch(postId, branchId) {
  const { rows } = await query(
    `SELECT id FROM posts WHERE id = $1 AND branch_id = $2`,
    [postId, branchId]
  );
  if (!rows[0]) throw new PostError("Post not found", 404);
  return true;
}

// =============================================================================
// REACTIONS - one per person per post; switch = upsert, re-tap = clear
// =============================================================================

export async function setReaction(postId, profileId, reaction) {
  await query(
    `INSERT INTO post_reactions (post_id, profile_id, reaction)
     VALUES ($1, $2, $3)
     ON CONFLICT (post_id, profile_id) DO UPDATE SET reaction = EXCLUDED.reaction`,
    [postId, profileId, reaction]
  );
  return { reacted: true };
}

export async function clearReaction(postId, profileId) {
  await query(
    `DELETE FROM post_reactions WHERE post_id = $1 AND profile_id = $2`,
    [postId, profileId]
  );
  return { reacted: false };
}

// =============================================================================
// COMMENTS (migration 008)
// =============================================================================

/** A post's comments, oldest first, keyset by id (?after= for "load more"). */
export async function listComments(postId, { after = null, limit = 50 } = {}) {
  const cursor = after !== null ? "AND c.id > $2" : "";
  const params = after !== null ? [postId, after, limit] : [postId, limit];
  const { rows } = await query(
    `SELECT c.id,
            c.body,
            c.created_at AS "createdAt",
            c.profile_id AS "profileId",
            p.full_name  AS "authorName",
            p.role       AS "authorRole"
       FROM post_comments c
       JOIN profiles p ON p.id = c.profile_id
      WHERE c.post_id = $1
      ${cursor}
      ORDER BY c.id ASC
      LIMIT $${params.length}`,
    params
  );
  return rows.map((row) => ({
    ...row,
    id: toNumber(row.id),
    profileId: toNumber(row.profileId),
  }));
}

export async function addComment({ postId, profileId, body }) {
  const { rows } = await query(
    `INSERT INTO post_comments (post_id, profile_id, body)
     VALUES ($1, $2, $3)
     RETURNING id, created_at AS "createdAt"`,
    [postId, profileId, body]
  );
  return { id: toNumber(rows[0].id), createdAt: rows[0].createdAt };
}

/**
 * Delete a comment. Allowed for the comment's author or any admin, always
 * branch-scoped through the post. Anyone else (or a foreign branch) misses
 * the row and gets the same 404 - we never confirm what we can't touch.
 */
export async function deleteComment({ commentId, postId, profileId, role, branchId }) {
  const result = await query(
    `DELETE FROM post_comments c
      USING posts p
      WHERE c.id = $1
        AND c.post_id = $2
        AND p.id = c.post_id
        AND p.branch_id = $5
        AND (c.profile_id = $3 OR $4 = 'admin')`,
    [commentId, postId, profileId, role, branchId]
  );
  if (result.rowCount === 0) {
    throw new PostError("Comment not found, or you are not allowed to remove it", 404);
  }
  return { deleted: true };
}
