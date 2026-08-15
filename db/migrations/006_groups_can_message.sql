-- db/migrations/006_groups_can_message.sql
-- Feature 05 (Groups & Chat). The ONLY database change in this feature.
-- Run once:
--   psql -U school_app -d school -f db/migrations/006_groups_can_message.sql
-- Safe to re-run: the second run simply updates zero rows.
--
-- WHY THIS EXISTS
--   The owner ruled (feature 05 planning): parents may POST in their child's
--   class group (they still cannot send direct messages, post notices, or
--   attach nothing-sensitive rules - see the feature 05 decisions doc). The
--   seed created those 400 parent memberships with can_message = false, when
--   the rule was still "parents are read-only". This flips exactly those rows
--   so the can_message column stays the single source of truth for posting
--   permission - no special cases in application code.
--
-- DATA ONLY. No DDL, no new tables or columns. Touches nothing outside
-- group_members rows of parent-role members in class-type groups.

BEGIN;

UPDATE group_members
   SET can_message = true
  WHERE can_message = false
    AND group_id IN (SELECT id FROM groups WHERE type = 'class')
    AND profile_id IN (SELECT id FROM profiles WHERE role = 'parent');

COMMIT;
