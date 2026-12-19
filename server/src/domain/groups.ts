// Multi-tenant groups (workspaces): max 2 per user (1 private + 1 shared), invites, and type-level sync flags.
import { createHash, randomBytes } from "node:crypto";
import type { GroupInviteInfo, GroupRole, GroupSummary, GroupSyncFlags } from "../../../shared/types.ts";
import { tx, type DB } from "../db/db.ts";
import { linkOrCreateMaster } from "./masters.ts";

type Row = Record<string, any>;

const SEED_CATEGORIES: [string, string][] = [
  ["Ev", "#10b981"],
  ["İş", "#3b82f6"],
  ["Sağlık", "#ef4444"],
  ["Finans", "#f59e0b"],
  ["Sosyal", "#a855f7"],
  ["Kişisel", "#06b6d4"],
];

export const DEFAULT_SYNC: GroupSyncFlags = {
  tasks: true,
  habits: true,
  recurring: true,
  ordinary: true,
  birthdays: true,
};

function hashToken(raw: string): string {
  return createHash("sha256").update(raw).digest("hex");
}

function seedCategoriesForGroup(db: DB, groupId: number): void {
  for (const [name, color] of SEED_CATEGORIES) {
    const masterId = linkOrCreateMaster(db, "category", name);
    db.prepare("INSERT INTO categories (name, color, group_id, master_id) VALUES (?, ?, ?, ?)").run(name, color, groupId, masterId);
  }
}

function seedPrivateGroup(db: DB, userId: number): number {
  return tx(db, () => {
    const privId = Number(
      db.prepare("INSERT INTO groups (name, kind, created_by) VALUES ('Kişisel', 'private', ?)").run(userId).lastInsertRowid,
    );
    db.prepare(
      `INSERT INTO group_members (group_id, user_id, role, sync_tasks, sync_habits, sync_recurring, sync_ordinary, sync_birthdays)
       VALUES (?, ?, 'owner', 1, 1, 1, 1, 1)`,
    ).run(privId, userId);
    seedCategoriesForGroup(db, privId);
    for (const preset of ["Yemek yemek", "Yemek hazırlamak", "Duş / kişisel bakım", "Yol / ulaşım", "Dinlenme"]) {
      const masterId = linkOrCreateMaster(db, "ordinary", preset);
      db.prepare("INSERT INTO ordinary_presets (name, group_id, master_id) VALUES (?, ?, ?)").run(preset, privId, masterId);
    }
    return privId;
  });
}

/** Ensures a user has at least one workspace (creating "Kişisel" only if they have none) and a valid active_group_id. */
export function ensureUserGroups(db: DB, userId: number): number {
  let groups = db
    .prepare(
      `SELECT g.id, g.kind FROM groups g JOIN group_members m ON m.group_id = g.id
       WHERE m.user_id = ? ORDER BY CASE g.kind WHEN 'shared' THEN 0 ELSE 1 END, g.id`,
    )
    .all(userId) as { id: number; kind: string }[];

  if (groups.length === 0) {
    const privId = seedPrivateGroup(db, userId);
    groups = [{ id: privId, kind: "private" }];
  }

  const user = db.prepare("SELECT active_group_id FROM users WHERE id = ?").get(userId) as { active_group_id: number | null } | undefined;
  if (user?.active_group_id && groups.some((g) => g.id === user.active_group_id)) {
    return user.active_group_id;
  }

  const target = groups[0].id;
  db.prepare("UPDATE users SET active_group_id = ? WHERE id = ?").run(target, userId);
  return target;
}

export function listUserGroups(db: DB, userId: number): GroupSummary[] {
  ensureUserGroups(db, userId);
  const rows = db
    .prepare(
      `SELECT g.id, g.name, g.kind, m.role, m.sync_tasks, m.sync_habits, m.sync_recurring, m.sync_ordinary, m.sync_birthdays,
              (SELECT count(*) FROM group_members gm WHERE gm.group_id = g.id) AS member_count
       FROM groups g JOIN group_members m ON m.group_id = g.id
       WHERE m.user_id = ?
       ORDER BY CASE g.kind WHEN 'shared' THEN 0 ELSE 1 END, g.id`,
    )
    .all(userId) as Row[];
  return rows.map((r) => ({
    id: r.id,
    name: r.name,
    kind: r.kind,
    role: r.role as GroupRole,
    sync: {
      tasks: !!r.sync_tasks,
      habits: !!r.sync_habits,
      recurring: !!r.sync_recurring,
      ordinary: !!r.sync_ordinary,
      birthdays: !!r.sync_birthdays,
    },
    memberCount: r.member_count,
  }));
}

export function resolveActiveGroupId(db: DB, userId: number, requestedId: number | null): number {
  if (requestedId != null) {
    const ok = db.prepare("SELECT 1 FROM group_members WHERE group_id = ? AND user_id = ?").get(requestedId, userId);
    if (ok) return requestedId;
  }
  return ensureUserGroups(db, userId);
}

export function isGroupMember(db: DB, groupId: number, userId: number): boolean {
  return !!db.prepare("SELECT 1 FROM group_members WHERE group_id = ? AND user_id = ?").get(groupId, userId);
}

export function userPrivateGroupId(db: DB, userId: number): number {
  const row = db
    .prepare(
      `SELECT g.id FROM groups g JOIN group_members m ON m.group_id = g.id
       WHERE m.user_id = ? AND g.kind = 'private' LIMIT 1`,
    )
    .get(userId) as { id: number } | undefined;
  return row ? row.id : seedPrivateGroup(db, userId);
}

export function createPrivateGroup(db: DB, userId: number): GroupSummary {
  const id = userPrivateGroupId(db, userId);
  return listUserGroups(db, userId).find((g) => g.id === id)!;
}

export function deletePrivateGroup(db: DB, userId: number): number {
  const shared = db
    .prepare(
      `SELECT g.id FROM groups g JOIN group_members m ON m.group_id = g.id
       WHERE m.user_id = ? AND g.kind = 'shared' ORDER BY g.id LIMIT 1`,
    )
    .get(userId) as { id: number } | undefined;
  if (!shared) throw new Error("NEED_AT_LEAST_ONE_GROUP");
  const priv = db
    .prepare(
      `SELECT g.id FROM groups g JOIN group_members m ON m.group_id = g.id
       WHERE m.user_id = ? AND g.kind = 'private' LIMIT 1`,
    )
    .get(userId) as { id: number } | undefined;
  tx(db, () => {
    db.prepare("UPDATE users SET active_group_id = ? WHERE id = ?").run(shared.id, userId);
    if (priv) db.prepare("DELETE FROM groups WHERE id = ?").run(priv.id);
  });
  return shared.id;
}

export function countSharedGroups(db: DB, userId: number): number {
  return (
    db
      .prepare(
        `SELECT count(*) AS n FROM groups g JOIN group_members m ON m.group_id = g.id
         WHERE m.user_id = ? AND g.kind = 'shared'`,
      )
      .get(userId) as { n: number }
  ).n;
}

export function createSharedGroup(db: DB, userId: number, name: string, sync: Partial<GroupSyncFlags> = {}): GroupSummary {
  ensureUserGroups(db, userId);
  if (countSharedGroups(db, userId) >= 1) throw new Error("MAX_SHARED_GROUPS");
  const s: GroupSyncFlags = { ...DEFAULT_SYNC, ...sync };
  const id = tx(db, () => {
    const gid = Number(db.prepare("INSERT INTO groups (name, kind, created_by) VALUES (?, 'shared', ?)").run(name, userId).lastInsertRowid);
    db.prepare(
      `INSERT INTO group_members (group_id, user_id, role, sync_tasks, sync_habits, sync_recurring, sync_ordinary, sync_birthdays)
       VALUES (?, ?, 'owner', ?, ?, ?, ?, ?)`,
    ).run(gid, userId, s.tasks ? 1 : 0, s.habits ? 1 : 0, s.recurring ? 1 : 0, s.ordinary ? 1 : 0, s.birthdays ? 1 : 0);
    seedCategoriesForGroup(db, gid);
    db.prepare("UPDATE users SET active_group_id = ? WHERE id = ?").run(gid, userId);
    return gid;
  });
  return listUserGroups(db, userId).find((g) => g.id === id)!;
}

export function createGroupInvite(db: DB, groupId: number, userId: number): { token: string; expiresAt: string } {
  const g = db.prepare("SELECT kind FROM groups WHERE id = ?").get(groupId) as { kind: string } | undefined;
  if (!g || g.kind !== "shared") throw new Error("NOT_SHARED_GROUP");
  if (!isGroupMember(db, groupId, userId)) throw new Error("FORBIDDEN");
  const token = randomBytes(24).toString("base64url");
  const expiresAt = new Date(Date.now() + 7 * 86_400_000).toISOString();
  db.prepare("INSERT INTO group_invites (group_id, token_hash, created_by, expires_at) VALUES (?, ?, ?, ?)").run(
    groupId,
    hashToken(token),
    userId,
    expiresAt,
  );
  return { token, expiresAt };
}

export function previewGroupInvite(db: DB, token: string): GroupInviteInfo | null {
  const row = db
    .prepare(
      `SELECT i.group_id, i.expires_at, i.used_at, g.name AS group_name
       FROM group_invites i JOIN groups g ON g.id = i.group_id
       WHERE i.token_hash = ?`,
    )
    .get(hashToken(token)) as Row | undefined;
  if (!row || row.used_at || row.expires_at < new Date().toISOString()) return null;
  const members = (
    db
      .prepare("SELECT u.name FROM users u JOIN group_members m ON m.user_id = u.id WHERE m.group_id = ? ORDER BY u.id")
      .all(row.group_id) as { name: string }[]
  ).map((x) => x.name);
  return { groupId: row.group_id, groupName: row.group_name, members, expiresAt: row.expires_at };
}

export function joinGroupByInvite(db: DB, userId: number, token: string, sync: Partial<GroupSyncFlags> = {}): GroupSummary {
  ensureUserGroups(db, userId);
  const info = previewGroupInvite(db, token);
  if (!info) throw new Error("INVALID_INVITE");
  if (isGroupMember(db, info.groupId, userId)) {
    db.prepare("UPDATE users SET active_group_id = ? WHERE id = ?").run(info.groupId, userId);
    return listUserGroups(db, userId).find((g) => g.id === info.groupId)!;
  }
  if (countSharedGroups(db, userId) >= 1) throw new Error("MAX_SHARED_GROUPS");
  const s: GroupSyncFlags = {
    tasks: sync.tasks ?? false,
    habits: sync.habits ?? false,
    recurring: sync.recurring ?? false,
    ordinary: sync.ordinary ?? false,
    birthdays: sync.birthdays ?? false,
  };
  tx(db, () => {
    db.prepare(
      `INSERT INTO group_members (group_id, user_id, role, sync_tasks, sync_habits, sync_recurring, sync_ordinary, sync_birthdays)
       VALUES (?, ?, 'member', ?, ?, ?, ?, ?)`,
    ).run(info.groupId, userId, s.tasks ? 1 : 0, s.habits ? 1 : 0, s.recurring ? 1 : 0, s.ordinary ? 1 : 0, s.birthdays ? 1 : 0);
    db.prepare("UPDATE group_invites SET used_at = ? WHERE token_hash = ?").run(new Date().toISOString(), hashToken(token));
    db.prepare("UPDATE users SET active_group_id = ? WHERE id = ?").run(info.groupId, userId);
  });
  return listUserGroups(db, userId).find((g) => g.id === info.groupId)!;
}

export function updateGroupSync(db: DB, groupId: number, userId: number, sync: Partial<GroupSyncFlags>): GroupSummary {
  if (!isGroupMember(db, groupId, userId)) throw new Error("FORBIDDEN");
  const cur = listUserGroups(db, userId).find((g) => g.id === groupId)!;
  const next: GroupSyncFlags = { ...cur.sync, ...sync };
  db.prepare(
    `UPDATE group_members
     SET sync_tasks = ?, sync_habits = ?, sync_recurring = ?, sync_ordinary = ?, sync_birthdays = ?
     WHERE group_id = ? AND user_id = ?`,
  ).run(next.tasks ? 1 : 0, next.habits ? 1 : 0, next.recurring ? 1 : 0, next.ordinary ? 1 : 0, next.birthdays ? 1 : 0, groupId, userId);
  return listUserGroups(db, userId).find((g) => g.id === groupId)!;
}

export function leaveSharedGroup(db: DB, groupId: number, userId: number): number {
  const g = db.prepare("SELECT kind FROM groups WHERE id = ?").get(groupId) as { kind: string } | undefined;
  if (!g || g.kind !== "shared") throw new Error("CANNOT_LEAVE_PRIVATE");
  if (!isGroupMember(db, groupId, userId)) throw new Error("FORBIDDEN");
  const privId = userPrivateGroupId(db, userId);
  tx(db, () => {
    db.prepare("DELETE FROM group_members WHERE group_id = ? AND user_id = ?").run(groupId, userId);
    db.prepare("UPDATE users SET active_group_id = ? WHERE id = ?").run(privId, userId);
  });
  return privId;
}

export function isPrivateGroup(db: DB, groupId: number): boolean {
  const g = db.prepare("SELECT kind FROM groups WHERE id = ?").get(groupId) as { kind: string } | undefined;
  return g?.kind === "private";
}

export function userSharedGroupIds(db: DB, userId: number): number[] {
  return (
    db
      .prepare(
        `SELECT g.id FROM groups g JOIN group_members m ON m.group_id = g.id
         WHERE m.user_id = ? AND g.kind = 'shared' ORDER BY g.id`,
      )
      .all(userId) as { id: number }[]
  ).map((r) => r.id);
}

/** Returns group IDs whose items of `kind` should be visible in `activeGroupId` (active group + synced private groups). */
export function visibleGroupIdsFor(db: DB, activeGroupId: number, syncColumn: "sync_tasks" | "sync_habits" | "sync_recurring" | "sync_ordinary" | "sync_birthdays"): number[] {
  const g = db.prepare("SELECT kind FROM groups WHERE id = ?").get(activeGroupId) as { kind: string } | undefined;
  if (!g || g.kind === "private") return [activeGroupId];
  const syncedUsers = (
    db.prepare(`SELECT user_id FROM group_members WHERE group_id = ? AND ${syncColumn} = 1`).all(activeGroupId) as { user_id: number }[]
  ).map((r) => r.user_id);
  const out = new Set<number>([activeGroupId]);
  for (const uid of syncedUsers) {
    const priv = db
      .prepare(
        `SELECT g.id FROM groups g JOIN group_members m ON m.group_id = g.id
         WHERE m.user_id = ? AND g.kind = 'private' LIMIT 1`,
      )
      .get(uid) as { id: number } | undefined;
    if (priv) out.add(priv.id);
  }
  return [...out];
}
