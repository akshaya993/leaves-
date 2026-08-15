-- db/migrations/007_group_pins.sql
-- Feature 05 (Groups) follow-up, owner-approved on 2026-08-15.
-- Run once:
--   psql -U school_app -d school -f db/migrations/007_group_pins.sql
-- Safe to re-run: IF NOT EXISTS guards the statement.
--
-- WHY THIS EXISTS
--   The owner replaced in-chat "notice" banners with PINS created from the
--   broadcast composer: a pin is a message that also sits in the group's
--   pinned strip for a chosen number of days. Expiry must be stored, and the
--   frozen messages table had no place for it - so this adds exactly ONE
--   nullable column. NULL = a normal message (every existing row). A
--   timestamp = pinned until that moment.
--
-- No new table. No index change (the existing idx_messages_group_time covers
-- the per-group scan at this scale). Nothing else is touched.

BEGIN;

ALTER TABLE messages
  ADD COLUMN IF NOT EXISTS pinned_until TIMESTAMPTZ;

COMMIT;
