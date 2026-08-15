-- db/migrations/008_post_comments.sql
-- Feature 12 (Posts) - the ONLY DDL in this feature, owner-approved.
-- Run once:
--   psql -U school_app -d school -f db/migrations/008_post_comments.sql
-- Safe to re-run: IF NOT EXISTS guards both statements.
--
-- WHY THIS EXISTS
--   The owner added comments to v1 ("they can like or comment"). The frozen
--   schema has reactions but no comments table, so one table is added. It
--   follows the house conventions exactly: BIGINT identity PK, cascade with
--   the post (a hard-deleted post takes its comments, same as reactions),
--   TIMESTAMPTZ default now(), and one keyset index for the per-post list.
--   No edit history and no soft-delete in v1: the author or an admin can
--   delete a comment (moderation), nobody can edit one.

BEGIN;

CREATE TABLE IF NOT EXISTS post_comments (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  post_id BIGINT NOT NULL REFERENCES posts(id) ON DELETE CASCADE,
  profile_id BIGINT NOT NULL REFERENCES profiles(id),
  body TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_post_comments_post ON post_comments(post_id, id);

COMMIT;
