// Migration 33: Vision Board infinite canvas tables (vision_images and vision_items), scoped per group.
import type { DB } from "./db.ts";

export function migration33(db: DB): void {
  db.exec(`
    CREATE TABLE vision_images (
      id INTEGER PRIMARY KEY,
      group_id INTEGER NOT NULL REFERENCES groups(id) ON DELETE CASCADE,
      mime TEXT NOT NULL,
      data BLOB NOT NULL,
      width INTEGER,
      height INTEGER,
      created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
      created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
    );
    CREATE INDEX vision_images_group ON vision_images(group_id);

    CREATE TABLE vision_items (
      id INTEGER PRIMARY KEY,
      group_id INTEGER NOT NULL REFERENCES groups(id) ON DELETE CASCADE,
      kind TEXT NOT NULL CHECK (kind IN ('note', 'image', 'epic')),
      x REAL NOT NULL DEFAULT 0,
      y REAL NOT NULL DEFAULT 0,
      w REAL NOT NULL DEFAULT 240,
      h REAL NOT NULL DEFAULT 160,
      z_index INTEGER NOT NULL DEFAULT 1,
      title TEXT NOT NULL DEFAULT '',
      body TEXT NOT NULL DEFAULT '',
      color TEXT NOT NULL DEFAULT '',
      image_id INTEGER REFERENCES vision_images(id) ON DELETE CASCADE,
      epic_id INTEGER REFERENCES epics(id) ON DELETE SET NULL,
      created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
      created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
      updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
    );
    CREATE INDEX vision_items_group ON vision_items(group_id);
    CREATE INDEX vision_items_epic ON vision_items(epic_id);
  `);
}
