// Migration 30: Multi-tenant groups (workspaces) with zero-loss backfill for existing prod data.
// Creates groups, group_members (with type-level sync flags), and group_invites; adds group_id to tenant tables.
// Self-verifying inside the migration transaction: rolls back on any failed check.
import type { DatabaseSync } from "node:sqlite";

const TENANT_TABLES = [
  "sprints",
  "tasks",
  "epics",
  "categories",
  "recurring_rules",
  "calendar_events",
  "event_rules",
  "bad_habits",
  "ordinary_presets",
  "birthdays",
  "retro_items",
  "availability",
  "activity",
] as const;

const SEED_CATEGORIES: [string, string][] = [
  ["Ev", "#10b981"],
  ["İş", "#3b82f6"],
  ["Sağlık", "#ef4444"],
  ["Finans", "#f59e0b"],
  ["Sosyal", "#a855f7"],
  ["Kişisel", "#06b6d4"],
];

export function migration30(db: DatabaseSync): void {
  db.exec(`
    CREATE TABLE groups (
      id INTEGER PRIMARY KEY,
      name TEXT NOT NULL,
      kind TEXT NOT NULL CHECK (kind IN ('private', 'shared')),
      created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
      created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
    );
    CREATE TABLE group_members (
      group_id INTEGER NOT NULL REFERENCES groups(id) ON DELETE CASCADE,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      role TEXT NOT NULL DEFAULT 'member' CHECK (role IN ('owner', 'member')),
      sync_tasks INTEGER NOT NULL DEFAULT 1,
      sync_habits INTEGER NOT NULL DEFAULT 1,
      sync_recurring INTEGER NOT NULL DEFAULT 1,
      sync_ordinary INTEGER NOT NULL DEFAULT 1,
      sync_birthdays INTEGER NOT NULL DEFAULT 1,
      joined_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
      PRIMARY KEY (group_id, user_id)
    );
    CREATE INDEX group_members_user ON group_members(user_id);
    CREATE TABLE group_invites (
      id INTEGER PRIMARY KEY,
      group_id INTEGER NOT NULL REFERENCES groups(id) ON DELETE CASCADE,
      token_hash TEXT NOT NULL UNIQUE,
      created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
      expires_at TEXT NOT NULL,
      used_at TEXT,
      created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
    );
    ALTER TABLE users ADD COLUMN active_group_id INTEGER REFERENCES groups(id) ON DELETE SET NULL;
  `);

  for (const table of TENANT_TABLES) {
    db.exec(`ALTER TABLE ${table} ADD COLUMN group_id INTEGER REFERENCES groups(id) ON DELETE CASCADE;`);
    db.exec(`CREATE INDEX ${table}_group ON ${table}(group_id);`);
  }

  // Recreate v_calendar_events view to include e.group_id.
  db.exec(`
    DROP VIEW v_calendar_events;
    CREATE VIEW v_calendar_events AS
      SELECT e.id, e.title, e.note, e.kind, e.ordinary, e.group_id, e.rule_id, e.occurrence_date, e.created_by, e.item_id,
             i.date, i.end_date, i.start_time, i.end_time, i.status, i.sp, i.created_at, i.updated_at
      FROM calendar_events e JOIN calendar_items i ON i.id = e.item_id;
  `);

  // Zero-loss backfill: if existing users or rows exist, link them to Group #1 ("Ortak")
  // and create an empty "Kişisel" workspace for each existing user.
  const users = db.prepare("SELECT id, is_admin FROM users ORDER BY id").all() as { id: number; is_admin: number }[];
  const hasAnyData =
    users.length > 0 ||
    TENANT_TABLES.some((t) => ((db.prepare(`SELECT count(*) AS n FROM ${t}`).get() as { n: number }).n ?? 0) > 0);

  if (hasAnyData) {
    const ownerId = users.find((u) => u.is_admin)?.id ?? users[0]?.id ?? null;
    const sharedId = Number(
      db.prepare("INSERT INTO groups (name, kind, created_by) VALUES ('Ortak', 'shared', ?)").run(ownerId).lastInsertRowid,
    );
    for (const u of users) {
      db.prepare(
        `INSERT INTO group_members (group_id, user_id, role, sync_tasks, sync_habits, sync_recurring, sync_ordinary, sync_birthdays)
         VALUES (?, ?, ?, 1, 1, 1, 1, 1)`,
      ).run(sharedId, u.id, u.is_admin || u.id === ownerId ? "owner" : "member");
      db.prepare("UPDATE users SET active_group_id = ? WHERE id = ?").run(sharedId, u.id);
    }
    for (const table of TENANT_TABLES) {
      db.prepare(`UPDATE ${table} SET group_id = ? WHERE group_id IS NULL`).run(sharedId);
    }
    // Create an empty "Kişisel" private workspace for each existing user.
    for (const u of users) {
      const privId = Number(
        db.prepare("INSERT INTO groups (name, kind, created_by) VALUES ('Kişisel', 'private', ?)").run(u.id).lastInsertRowid,
      );
      db.prepare(
        `INSERT INTO group_members (group_id, user_id, role, sync_tasks, sync_habits, sync_recurring, sync_ordinary, sync_birthdays)
         VALUES (?, ?, 'owner', 1, 1, 1, 1, 1)`,
      ).run(privId, u.id);
      for (const [name, color] of SEED_CATEGORIES) {
        db.prepare("INSERT INTO categories (name, color, group_id) VALUES (?, ?, ?)").run(name, color, privId);
      }
    }
    // Self-verify zero orphaned NULL group_id rows.
    for (const table of TENANT_TABLES) {
      const missing = (db.prepare(`SELECT count(*) AS n FROM ${table} WHERE group_id IS NULL`).get() as { n: number }).n;
      if (missing > 0) throw new Error(`migration 30 check failed: ${table} has ${missing} rows without group_id`);
    }
  }
}
