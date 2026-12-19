// Migration 32: extend global master_templates to categories and ordinary presets,
// silently backfill master_id across all tenant tables, and merge same-group duplicates.
import type { DB } from "./db.ts";
import { linkOrCreateMaster } from "../domain/masters.ts";

export function migration32(db: DB): void {
  // Expand master_templates.kind CHECK constraint while preserving existing rows and IDs.
  db.exec(`
    CREATE TABLE master_templates_new (
      id INTEGER PRIMARY KEY,
      kind TEXT NOT NULL CHECK (kind IN ('habit_good', 'habit_bad', 'recurring', 'category', 'ordinary')),
      name TEXT NOT NULL,
      normalized_name TEXT NOT NULL,
      usage_count INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
      UNIQUE (kind, normalized_name)
    );
    INSERT INTO master_templates_new (id, kind, name, normalized_name, usage_count, created_at)
      SELECT id, kind, name, normalized_name, usage_count, created_at FROM master_templates;
    DROP TABLE master_templates;
    ALTER TABLE master_templates_new RENAME TO master_templates;
    CREATE INDEX master_templates_kind_usage ON master_templates(kind, usage_count DESC);

    ALTER TABLE categories ADD COLUMN master_id INTEGER REFERENCES master_templates(id) ON DELETE SET NULL;
    ALTER TABLE ordinary_presets ADD COLUMN master_id INTEGER REFERENCES master_templates(id) ON DELETE SET NULL;
  `);

  // Silently link existing categories, ordinary presets, habits, and recurring rules to master_templates.
  const cats = db.prepare("SELECT id, name, group_id, archived FROM categories ORDER BY id").all() as {
    id: number;
    name: string;
    group_id: number | null;
    archived: number;
  }[];
  const seenCat = new Map<string, number>();
  for (const c of cats) {
    const mid = linkOrCreateMaster(db, "category", c.name);
    const key = `${c.group_id ?? "null"}:${mid}`;
    const canonical = seenCat.get(key);
    if (canonical != null) {
      // Repoint tasks and recurring rules from the duplicate category to the canonical one.
      db.prepare("UPDATE tasks SET category_id = ? WHERE category_id = ?").run(canonical, c.id);
      db.prepare("UPDATE recurring_rules SET category_id = ? WHERE category_id = ?").run(canonical, c.id);
      db.prepare("DELETE FROM categories WHERE id = ?").run(c.id);
    } else {
      seenCat.set(key, c.id);
      db.prepare("UPDATE categories SET master_id = ? WHERE id = ?").run(mid, c.id);
    }
  }

  const presets = db.prepare("SELECT id, name, group_id FROM ordinary_presets ORDER BY id").all() as {
    id: number;
    name: string;
    group_id: number | null;
  }[];
  const seenPreset = new Map<string, number>();
  for (const p of presets) {
    const mid = linkOrCreateMaster(db, "ordinary", p.name);
    const key = `${p.group_id ?? "null"}:${mid}`;
    if (seenPreset.has(key)) {
      db.prepare("DELETE FROM ordinary_presets WHERE id = ?").run(p.id);
    } else {
      seenPreset.set(key, p.id);
      db.prepare("UPDATE ordinary_presets SET master_id = ? WHERE id = ?").run(mid, p.id);
    }
  }

  const habits = db.prepare("SELECT id, name, kind, master_id FROM bad_habits ORDER BY id").all() as {
    id: number;
    name: string;
    kind: string;
    master_id: number | null;
  }[];
  for (const h of habits) {
    if (h.master_id != null) continue;
    const mid = linkOrCreateMaster(db, h.kind === "good" ? "habit_good" : "habit_bad", h.name);
    db.prepare("UPDATE bad_habits SET master_id = ? WHERE id = ?").run(mid, h.id);
  }

  const rules = db.prepare("SELECT id, title, master_id FROM recurring_rules ORDER BY id").all() as {
    id: number;
    title: string;
    master_id: number | null;
  }[];
  for (const r of rules) {
    if (r.master_id != null) continue;
    const mid = linkOrCreateMaster(db, "recurring", r.title);
    db.prepare("UPDATE recurring_rules SET master_id = ? WHERE id = ?").run(mid, r.id);
  }
}
