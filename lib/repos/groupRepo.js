// lib/repos/groupRepo.js
// -----------------------------------------------------------------------------
// EVERY SQL STATEMENT FOR GROUPS & CHAT LIVES IN THIS FILE.
//
// DB CONTRACT: groups, group_members, messages and message_reactions all
// already exist in db/schema.sql. db/migrations/006_groups_can_message.sql
// flipped class-group parents to can_message = true (owner decision). NO DDL
// IN THIS FILE.
//
// THE INVARIANTS (locked with the owner):
//   - unread counts are DERIVED from group_members.last_read_at - never a
//     stored counter
//   - membership is checked by JOINing group_members, ALWAYS with the session
//     profile id - a groupId from the client proves nothing
//   - parents never see another parent's profile id or contact info - the
//     members query strips at SELECT time, in SQL
//   - parents never get direct chats; direct groups are staff-only
// -----------------------------------------------------------------------------

import { query, withTransaction } from "@/lib/db";

/** Same shape as the other features' errors - routes catch by name. */
export class GroupError extends Error {
  constructor(message, status) {
    super(message);
    this.name = "GroupError";
    this.status = status;
  }
}

function toNumber(value) {
  return Number(value);
}

// =============================================================================
// SIDEBAR - my groups with derived unread counts
// =============================================================================

/**
 * Every group the signed-in person belongs to, with prefs, the derived unread
 * count (messages newer than last_read_at, excluding ones I sent myself), the
 * latest message preview, and - for direct groups - the OTHER person's name
 * as the display name.
 */
export async function getUserGroups(profileId) {
  const { rows } = await query(
    `SELECT g.id,
            g.type,
            g.class_id AS "classId",
            c.class_number AS "classNumber",
            c.section,
            CASE WHEN g.type = 'direct' THEN
              (SELECT p.full_name FROM group_members gm2
                JOIN profiles p ON p.id = gm2.profile_id
                WHERE gm2.group_id = g.id AND gm2.profile_id <> $1 LIMIT 1)
             ELSE g.name END AS "name",
            gm.can_message AS "canMessage",
            gm.is_muted    AS "isMuted",
            gm.is_archived AS "isArchived",
            (SELECT count(*)::int FROM messages m
              WHERE m.group_id = g.id
                AND m.created_at > gm.last_read_at
                AND m.sender_id <> $1) AS "unreadCount",
            (SELECT m2.content FROM messages m2
              WHERE m2.group_id = g.id ORDER BY m2.id DESC LIMIT 1) AS "lastMessage",
            (SELECT m3.created_at FROM messages m3
              WHERE m3.group_id = g.id ORDER BY m3.id DESC LIMIT 1) AS "lastMessageAt"
       FROM group_members gm
       JOIN groups g ON g.id = gm.group_id
       LEFT JOIN classes c ON c.id = g.class_id
      WHERE gm.profile_id = $1
      ORDER BY gm.is_archived, g.type, c.class_number NULLS LAST, c.section, g.name`,
    [profileId]
  );
  return rows.map((row) => ({
    ...row,
    id: toNumber(row.id),
    classId: row.classId === null ? null : toNumber(row.classId),
    unreadCount: toNumber(row.unreadCount),
  }));
}

/**
 * The membership wall every group route passes through. Returns the group +
 * the caller's membership row, or throws 403. Nothing about a group - not its
 * existence, not its name - reaches a non-member.
 */
export async function getGroupIfMember(groupId, profileId) {
  const { rows } = await query(
    `SELECT g.id, g.branch_id AS "branchId", g.type, g.name,
            g.class_id AS "classId",
            gm.can_message AS "canMessage", gm.is_muted AS "isMuted",
            gm.is_archived AS "isArchived"
       FROM groups g
       JOIN group_members gm ON gm.group_id = g.id AND gm.profile_id = $2
      WHERE g.id = $1`,
    [groupId, profileId]
  );
  if (!rows[0]) {
    throw new GroupError("You are not a member of this group", 403);
  }
  const row = rows[0];
  return {
    ...row,
    id: toNumber(row.id),
    branchId: toNumber(row.branchId),
    classId: row.classId === null ? null : toNumber(row.classId),
  };
}

// =============================================================================
// MESSAGES - keyset pagination in both directions, never OFFSET
// =============================================================================

/**
 * One page of a group's messages with sender labels and reactions.
 *   no cursor     -> the latest page (newest 50)
 *   afterId       -> messages NEWER than it (the 5-second poll)
 *   beforeId      -> messages OLDER than it (scroll-up history)
 * Sender labels join staff_details for a teacher's core subject; reactions
 * aggregate as JSON in one lateral subquery (no per-message loops).
 */
export async function getMessages(groupId, { beforeId = null, afterId = null, limit = 50 } = {}) {
  const direction = afterId !== null ? "after" : beforeId !== null ? "before" : "latest";
  const cursorClause =
    direction === "after" ? "AND m.id > $2" : direction === "before" ? "AND m.id < $2" : "";

  const params = direction === "latest" ? [groupId] : [groupId, direction === "after" ? afterId : beforeId];
  const limitParam = params.length + 1;
  params.push(limit);

  const { rows } = await query(
    `SELECT * FROM (
       SELECT m.id,
              m.sender_id AS "senderId",
              p.full_name AS "senderName",
              p.role      AS "senderRole",
              sj.subject_name AS "senderSubject",
              m.content,
              m.image_url AS "imageUrl",
              m.is_notice AS "isNotice",
              m.created_at AS "createdAt",
              COALESCE(reac.reactions, '[]'::json) AS "reactions"
         FROM messages m
         JOIN profiles p ON p.id = m.sender_id
         LEFT JOIN staff_details sd ON sd.profile_id = p.id
         LEFT JOIN subjects sj ON sj.id = sd.core_subject_id
         LEFT JOIN LATERAL (
           SELECT json_agg(json_build_object(
                    'emoji', r.emoji, 'profileId', r.profile_id, 'fullName', rp.full_name
                  ) ORDER BY r.emoji) AS reactions
             FROM message_reactions r
             JOIN profiles rp ON rp.id = r.profile_id
            WHERE r.message_id = m.id
         ) reac ON true
        WHERE m.group_id = $1
        ${cursorClause}
        ORDER BY m.id ${direction === "before" ? "DESC" : "ASC"}
        LIMIT $${limitParam}
     ) page ORDER BY id ASC`,
    params
  );

  return rows.map((row) => ({
    ...row,
    id: toNumber(row.id),
    senderId: toNumber(row.senderId),
    reactions: (row.reactions ?? []).map((reaction) => ({
      emoji: reaction.emoji,
      profileId: toNumber(reaction.profileId),
      fullName: reaction.fullName,
    })),
  }));
}

/** Insert one message. content may be null when an attachment is present. */
export async function sendMessage({ groupId, senderId, content, imageUrl = null, isNotice = false }) {
  const { rows } = await query(
    `INSERT INTO messages (group_id, sender_id, content, image_url, is_notice)
     VALUES ($1, $2, $3, $4, $5)
     RETURNING id, created_at AS "createdAt"`,
    [groupId, senderId, content, imageUrl, isNotice]
  );
  return { id: toNumber(rows[0].id), createdAt: rows[0].createdAt };
}

/** Mark the group read for this member NOW (drives the unread badge to 0). */
export async function markRead(groupId, profileId) {
  await query(
    `UPDATE group_members SET last_read_at = now()
      WHERE group_id = $1 AND profile_id = $2`,
    [groupId, profileId]
  );
}

/**
 * Member ids to buzz for a new message. Excludes the sender (they wrote it)
 * and MUTED members (owner's rule, 2026-08-15: mute now means "no phone buzz
 * for this group's messages" - the unread badge still shows in the sidebar).
 */
export async function listMemberIdsForPush(groupId, excludeProfileId) {
  const { rows } = await query(
    `SELECT profile_id FROM group_members
      WHERE group_id = $1 AND profile_id <> $2 AND is_muted = false`,
    [groupId, excludeProfileId]
  );
  return rows.map((row) => toNumber(row.profile_id));
}

// =============================================================================
// REACTIONS - one per member per message; tapping the same emoji removes it
// =============================================================================

export async function toggleReaction(messageId, profileId, emoji) {
  const existing = await query(
    `SELECT emoji FROM message_reactions
      WHERE message_id = $1 AND profile_id = $2`,
    [messageId, profileId]
  );

  if (existing.rows[0] && existing.rows[0].emoji === emoji) {
    await query(
      `DELETE FROM message_reactions WHERE message_id = $1 AND profile_id = $2`,
      [messageId, profileId]
    );
    return { reacted: false };
  }

  await query(
    `INSERT INTO message_reactions (message_id, profile_id, emoji)
     VALUES ($1, $2, $3)
     ON CONFLICT (message_id, profile_id) DO UPDATE SET emoji = EXCLUDED.emoji`,
    [messageId, profileId, emoji]
  );
  return { reacted: true };
}

// =============================================================================
// MEMBERS - the privacy wall lives in SQL
// =============================================================================

/**
 * The members list. A PARENT viewer gets names, roles and subject labels
 * ONLY - no profile ids, no phone numbers, nothing clickable; the columns
 * simply are not selected. A staff/admin viewer additionally gets profile ids
 * (needed for the direct-message buttons) and posting permission.
 */
export async function getMembers(groupId, viewerRole) {
  const baseFrom = `
       FROM group_members gm
       JOIN profiles p ON p.id = gm.profile_id
       LEFT JOIN staff_details sd ON sd.profile_id = p.id
       LEFT JOIN subjects sj ON sj.id = sd.core_subject_id
      WHERE gm.group_id = $1
      ORDER BY CASE p.role WHEN 'admin' THEN 0 WHEN 'teacher' THEN 1 ELSE 2 END, p.full_name`;

  if (viewerRole === "parent") {
    const { rows } = await query(
      `SELECT p.full_name AS "fullName", p.role,
              sj.subject_name AS "subjectName"
       ${baseFrom}`,
      [groupId]
    );
    return rows; // deliberately no profile id - see the header note
  }

  const { rows } = await query(
    `SELECT p.id AS "profileId", p.full_name AS "fullName", p.role,
            sj.subject_name AS "subjectName", gm.can_message AS "canMessage"
     ${baseFrom}`,
    [groupId]
  );
  return rows.map((row) => ({ ...row, profileId: toNumber(row.profileId) }));
}

/** Mute/archive for the CALLER only. Columns are whitelisted - never raw
 *  client text in SQL. */
export async function setPrefs(groupId, profileId, { isMuted, isArchived }) {
  const sets = [];
  const params = [groupId, profileId];
  if (isMuted !== undefined) {
    params.push(Boolean(isMuted));
    sets.push(`is_muted = $${params.length}`);
  }
  if (isArchived !== undefined) {
    params.push(Boolean(isArchived));
    sets.push(`is_archived = $${params.length}`);
  }
  if (sets.length === 0) return;
  await query(
    `UPDATE group_members SET ${sets.join(", ")}
      WHERE group_id = $1 AND profile_id = $2`,
    params
  );
}

// =============================================================================
// ADMIN - create groups, manage members (no DDL anywhere; the frozen tables
// support all of it)
// =============================================================================

/**
 * Create a named group (type 'staff' - a committee/team room) and add the
 * chosen members in one transaction. The creator is ALWAYS added as a member
 * automatically: sidebars are membership-only for everyone (owner's rule), so
 * a group its creator wasn't in would vanish from their own screen. Only
 * staff roles (admin/teacher) may be added to a staff group - parents live in
 * class groups, and bus drivers have no groups (owner's rules).
 */
export async function createStaffGroup({ branchId, name, memberIds, createdBy }) {
  return withTransaction(async (client) => {
    const withCreator = [...new Set([...memberIds, createdBy])];
    const valid = await client.query(
      `SELECT id FROM profiles
        WHERE branch_id = $1 AND role IN ('admin','teacher') AND id = ANY($2::bigint[])`,
      [branchId, withCreator]
    );
    const validIds = valid.rows.map((row) => toNumber(row.id));
    if (validIds.length === 0) {
      throw new GroupError("Select at least one staff member", 400);
    }

    const inserted = await client.query(
      `INSERT INTO groups (branch_id, type, name)
       VALUES ($1, 'staff', $2)
       RETURNING id`,
      [branchId, name]
    );
    const groupId = toNumber(inserted.rows[0].id);

    await client.query(
      `INSERT INTO group_members (group_id, profile_id, can_message)
       SELECT $1, unnest($2::bigint[]), true
       ON CONFLICT (group_id, profile_id) DO NOTHING`,
      [groupId, validIds]
    );

    return { groupId, memberCount: validIds.length };
  });
}

/**
 * Add one person to a group (admin). Rule enforcement: parents may only join
 * CLASS groups (posting allowed, matching migration 006); bus drivers join
 * nothing; staff joining anything can message.
 */
export async function addMemberToGroup({ branchId, groupId, profileId }) {
  return withTransaction(async (client) => {
    const group = await client.query(
      `SELECT id, type FROM groups WHERE id = $1 AND branch_id = $2 FOR UPDATE`,
      [groupId, branchId]
    );
    if (!group.rows[0]) throw new GroupError("Group not found", 404);

    const person = await client.query(
      `SELECT id, role FROM profiles WHERE id = $1 AND branch_id = $2`,
      [profileId, branchId]
    );
    const target = person.rows[0];
    if (!target) throw new GroupError("That person is not in this branch", 404);
    if (target.role === "bus") {
      throw new GroupError("Bus staff do not have groups", 400);
    }
    if (target.role === "parent" && group.rows[0].type !== "class") {
      throw new GroupError("Parents can only be members of class groups", 400);
    }

    await client.query(
      `INSERT INTO group_members (group_id, profile_id, can_message)
       VALUES ($1, $2, true)
       ON CONFLICT (group_id, profile_id) DO NOTHING`,
      [groupId, profileId]
    );
    return { added: true };
  });
}

/** Remove one member (admin). The messages they already wrote stay - history
 *  is not rewritten. */
export async function removeMemberFromGroup({ branchId, groupId, profileId }) {
  const result = await query(
    `DELETE FROM group_members
      WHERE group_id = $1 AND profile_id = $2
        AND group_id IN (SELECT id FROM groups WHERE branch_id = $3)`,
    [groupId, profileId, branchId]
  );
  if (result.rowCount === 0) {
    throw new GroupError("That person is not a member of this group", 404);
  }
  return { removed: true };
}

// =============================================================================
// DIRECT (1-on-1) CHATS - staff only
// =============================================================================

/**
 * Find the existing direct group between two staff members, or create it.
 * Both must be admin/teacher in this branch - a parent or bus id can never
 * produce a direct group. One round of checks, one small transaction.
 */
export async function getOrCreateDirectGroup({ branchId, userA, userB }) {
  if (userA === userB) {
    throw new GroupError("You cannot start a direct chat with yourself", 400);
  }

  const staff = await query(
    `SELECT id FROM profiles
      WHERE branch_id = $1 AND role IN ('admin','teacher') AND id = ANY($2::bigint[])`,
    [branchId, [userA, userB]]
  );
  if (staff.rows.length !== 2) {
    throw new GroupError("Direct chats are only between staff members", 403);
  }

  const existing = await query(
    `SELECT g.id
       FROM groups g
      WHERE g.branch_id = $1 AND g.type = 'direct'
        AND EXISTS (SELECT 1 FROM group_members a WHERE a.group_id = g.id AND a.profile_id = $2)
        AND EXISTS (SELECT 1 FROM group_members b WHERE b.group_id = g.id AND b.profile_id = $3)
      LIMIT 1`,
    [branchId, userA, userB]
  );
  if (existing.rows[0]) return { groupId: toNumber(existing.rows[0].id), created: false };

  return withTransaction(async (client) => {
    const inserted = await client.query(
      `INSERT INTO groups (branch_id, type, name) VALUES ($1, 'direct', 'Direct chat')
       RETURNING id`,
      [branchId]
    );
    const groupId = toNumber(inserted.rows[0].id);
    await client.query(
      `INSERT INTO group_members (group_id, profile_id, can_message)
       VALUES ($1, $2, true), ($1, $3, true)`,
      [groupId, userA, userB]
    );
    return { groupId, created: true };
  });
}

/** The staff directory for the "new direct chat" picker (everyone but me). */
export async function listStaffDirectory(branchId, excludeProfileId) {
  const { rows } = await query(
    `SELECT p.id AS "profileId", p.full_name AS "fullName", p.role,
            sj.subject_name AS "subjectName"
       FROM profiles p
       LEFT JOIN staff_details sd ON sd.profile_id = p.id
       LEFT JOIN subjects sj ON sj.id = sd.core_subject_id
      WHERE p.branch_id = $1 AND p.role IN ('admin','teacher') AND p.id <> $2
      ORDER BY p.role, p.full_name`,
    [branchId, excludeProfileId]
  );
  return rows.map((row) => ({ ...row, profileId: toNumber(row.profileId) }));
}

/**
 * Who CAN be added to this group (the admin's add-member picker). Owner's
 * rule: for a CLASS group the list is EVERY staff member of the branch PLUS
 * the parents of that class's students, minus existing members. For a STAFF
 * group: branch staff not yet in it. Direct groups take nobody (membership is
 * fixed at creation).
 */
export async function listCandidatesForGroup(branchId, groupId) {
  const group = await query(
    `SELECT type, class_id AS "classId" FROM groups WHERE id = $1 AND branch_id = $2`,
    [groupId, branchId]
  );
  const g = group.rows[0];
  if (!g) throw new GroupError("Group not found", 404);
  if (g.type === "direct") return [];

  if (g.type === "class") {
    const { rows } = await query(
      `SELECT * FROM (
         SELECT p.id AS "profileId", p.full_name AS "fullName", p.role
           FROM profiles p
          WHERE p.branch_id = $2 AND p.role IN ('admin','teacher')
         UNION
         SELECT DISTINCT p.id, p.full_name, p.role
           FROM students s JOIN profiles p ON p.id = s.parent_profile_id
          WHERE s.class_id = $3 AND s.is_active = true
       ) cand
       WHERE cand."profileId" NOT IN (
         SELECT profile_id FROM group_members WHERE group_id = $1
       )
       ORDER BY cand.role, cand."fullName"`,
      [groupId, branchId, g.classId]
    );
    return rows.map((row) => ({ ...row, profileId: toNumber(row.profileId) }));
  }

  const { rows } = await query(
    `SELECT p.id AS "profileId", p.full_name AS "fullName", p.role
       FROM profiles p
      WHERE p.branch_id = $1 AND p.role IN ('admin','teacher')
        AND p.id NOT IN (SELECT profile_id FROM group_members WHERE group_id = $2)
      ORDER BY p.full_name`,
    [branchId, groupId]
  );
  return rows.map((row) => ({ ...row, profileId: toNumber(row.profileId) }));
}

// =============================================================================
// PINS (added 2026-08-15 with migration 007)
// =============================================================================
// The owner replaced in-chat notice banners with PINS: announcements are
// pinned into a group from the broadcast composer, live in the group's pinned
// strip for a chosen number of days, and can be removed early by the creator
// or an admin. A pin IS a normal messages row (it also appears in the chat
// stream - owner's choice) with pinned_until set; NULL means "not a pin".
// is_notice is NOT reused for this (the Notice toggle was removed from chat).

/**
 * Pin content into a group for N days. The ROUTE enforces role + membership
 * + can_message before calling this.
 */
export async function pinMessage({ groupId, senderId, content, days }) {
  const { rows } = await query(
    `INSERT INTO messages (group_id, sender_id, content, is_notice, pinned_until)
     VALUES ($1, $2, $3, false, now() + ($4 || ' days')::interval)
     RETURNING id, pinned_until AS "pinnedUntil"`,
    [groupId, senderId, content, String(days)]
  );
  return { id: toNumber(rows[0].id), pinnedUntil: rows[0].pinnedUntil };
}

/**
 * Remove a pin early. The message stays in the chat stream - only the pin
 * expires. Allowed for the pin's creator or any admin (the caller's role is
 * passed by the route from the trusted session). A non-creator non-admin, or
 * a message that isn't an active pin, gets a 403-shaped miss.
 */
export async function unpinMessage({ messageId, groupId, actorId, actorRole, branchId }) {
  const { rows } = await query(
    `UPDATE messages m
        SET pinned_until = NULL
       FROM groups g
      WHERE m.id = $1
        AND m.group_id = $2
        AND g.id = m.group_id
        AND g.branch_id = $5
        AND m.pinned_until IS NOT NULL
        AND (m.sender_id = $3 OR $4 = 'admin')
      RETURNING m.id`,
    [messageId, groupId, actorId, actorRole, branchId]
  );
  if (!rows[0]) {
    throw new GroupError("Pin not found, or you are not allowed to remove it", 403);
  }
  return { id: toNumber(rows[0].id) };
}

/** The group's ACTIVE pins (not expired), soonest-expiring first. */
export async function getActivePins(groupId) {
  const { rows } = await query(
    `SELECT m.id,
            m.sender_id   AS "senderId",
            p.full_name   AS "senderName",
            p.role        AS "senderRole",
            m.content,
            m.created_at  AS "createdAt",
            m.pinned_until AS "pinnedUntil"
       FROM messages m
       JOIN profiles p ON p.id = m.sender_id
      WHERE m.group_id = $1
        AND m.pinned_until IS NOT NULL
        AND m.pinned_until > now()
      ORDER BY m.pinned_until ASC`,
    [groupId]
  );
  return rows.map((row) => ({
    ...row,
    id: toNumber(row.id),
    senderId: toNumber(row.senderId),
  }));
}

// =============================================================================
// ADMIN - delete a group (added 2026-08-15, owner's rule)
// =============================================================================

/**
 * Delete one group and everything in it, in ONE transaction, branch-scoped.
 * The FK reality: messages.group_id has NO cascade and group_members has
 * none either, so the order is reactions -> messages -> members -> group.
 *
 * OWNER'S GUARDRAIL (2026-08-15): only STAFF-type groups can be deleted.
 * Class groups are structural (they belong to classes; Feature 14 syncs
 * membership) and direct groups are private to their two members - neither
 * may be deleted from the admin UI.
 */
export async function deleteGroup({ branchId, groupId }) {
  return withTransaction(async (client) => {
    const group = await client.query(
      `SELECT id, type FROM groups WHERE id = $1 AND branch_id = $2 FOR UPDATE`,
      [groupId, branchId]
    );
    if (!group.rows[0]) throw new GroupError("Group not found", 404);
    if (group.rows[0].type !== "staff") {
      throw new GroupError("Only staff groups can be deleted", 400);
    }

    await client.query(
      `DELETE FROM message_reactions
        WHERE message_id IN (SELECT id FROM messages WHERE group_id = $1)`,
      [groupId]
    );
    await client.query(`DELETE FROM messages WHERE group_id = $1`, [groupId]);
    await client.query(`DELETE FROM group_members WHERE group_id = $1`, [groupId]);
    await client.query(`DELETE FROM groups WHERE id = $1`, [groupId]);

    return { deleted: true };
  });
}

/**
 * Rename a group (admin). Same guardrail: only STAFF-type groups. Class group
 * names come from the class itself; direct groups take their name from the
 * other member - renaming either would break that contract.
 */
export async function renameGroup({ branchId, groupId, name }) {
  const { rows } = await query(
    `UPDATE groups SET name = $3
      WHERE id = $1 AND branch_id = $2 AND type = 'staff'
      RETURNING id`,
    [groupId, branchId, name]
  );
  if (!rows[0]) {
    throw new GroupError("Group not found, or it cannot be renamed", 400);
  }
  return { id: toNumber(rows[0].id) };
}
