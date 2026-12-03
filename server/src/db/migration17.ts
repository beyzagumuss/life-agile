// Migration 17: one calendar_items table for task parts, events and habit logs (class-table inheritance).
// A planned, user-approved data move (the only non-additive migration, see AGENTS.md). It runs in the
// migration transaction and checks itself; any failed check throws, so the whole move rolls back.
// Design: openwiki/data-model.md "Calendar items".
import type { DatabaseSync } from "node:sqlite";

type Row = Record<string, unknown>;

/** Detail tables and the item type of their rows. habit_logs has no end_date. */
const DETAILS = [
  { table: "task_blocks", type: "part", endDate: true },
  { table: "calendar_events", type: "event", endDate: true },
  { table: "habit_logs", type: "habit", endDate: false },
] as const;

const SHARED = ["date", "end_date", "start_time", "end_time", "status", "created_at", "updated_at"] as const;

const n = (db: DatabaseSync, sql: string): number => (db.prepare(sql).get() as { n: number }).n;

function check(ok: boolean, what: string): void {
  if (!ok) throw new Error(`migration 17 check failed: ${what}`);
}

/** The views that read a detail row with its shared fields. Recreate them when calendar_items gets a column. */
export const ITEM_VIEWS = `
  CREATE VIEW v_task_blocks AS
    SELECT b.id, b.task_id, b.item_id, i.date, i.end_date, i.start_time, i.end_time, i.status, i.created_at, i.updated_at
    FROM task_blocks b JOIN calendar_items i ON i.id = b.item_id;
  CREATE VIEW v_calendar_events AS
    SELECT e.id, e.title, e.note, e.kind, e.rule_id, e.occurrence_date, e.created_by, e.item_id,
           i.date, i.end_date, i.start_time, i.end_time, i.status, i.created_at, i.updated_at
    FROM calendar_events e JOIN calendar_items i ON i.id = e.item_id;
  CREATE VIEW v_habit_logs AS
    SELECT l.id, l.habit_id, l.user_id, l.note, l.created_by, l.item_id,
           i.date, i.end_date, i.start_time, i.end_time, i.status, i.created_at, i.updated_at
    FROM habit_logs l JOIN calendar_items i ON i.id = l.item_id;
`;

export function migration17(db: DatabaseSync): void {
  const before = Object.fromEntries(DETAILS.map((d) => [d.table, n(db, `SELECT count(*) AS n FROM ${d.table}`)]));
  // A copy of the old shared values, to compare after the move.
  const snapshot = Object.fromEntries(
    DETAILS.map((d) => [
      d.table,
      db
        .prepare(
          `SELECT id, date, ${d.endDate ? "end_date" : "NULL AS end_date"}, start_time, end_time, status, created_at, updated_at FROM ${d.table} ORDER BY id`,
        )
        .all() as Row[],
    ]),
  );

  db.exec(`
    CREATE TABLE calendar_items (
      id INTEGER PRIMARY KEY,
      type TEXT NOT NULL CHECK (type IN ('part', 'event', 'habit')),
      date TEXT NOT NULL,
      end_date TEXT,
      start_time TEXT,
      end_time TEXT,
      status TEXT NOT NULL DEFAULT 'planned' CHECK (status IN ('planned', 'done', 'missed')),
      created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
      updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
      src_id INTEGER
    );
    CREATE INDEX calendar_items_src ON calendar_items(type, src_id);
  `);

  for (const d of DETAILS) {
    db.exec(`
      INSERT INTO calendar_items (type, date, end_date, start_time, end_time, status, created_at, updated_at, src_id)
        SELECT '${d.type}', date, ${d.endDate ? "end_date" : "NULL"}, start_time, end_time, status, created_at, updated_at, id
        FROM ${d.table} ORDER BY id;
      ALTER TABLE ${d.table} ADD COLUMN item_id INTEGER REFERENCES calendar_items(id);
      UPDATE ${d.table} SET item_id = (SELECT i.id FROM calendar_items i WHERE i.type = '${d.type}' AND i.src_id = ${d.table}.id);
    `);
  }

  // Checks before anything is dropped.
  for (const d of DETAILS) {
    check(n(db, `SELECT count(*) AS n FROM calendar_items WHERE type = '${d.type}'`) === before[d.table], `${d.table} row count`);
    check(n(db, `SELECT count(*) AS n FROM ${d.table} WHERE item_id IS NULL`) === 0, `${d.table} item_id not null`);
    check(
      n(db, `SELECT count(*) AS n FROM (SELECT item_id FROM ${d.table} GROUP BY item_id HAVING count(*) > 1)`) === 0,
      `${d.table} item_id unique`,
    );
  }
  check(n(db, "SELECT count(*) AS n FROM calendar_items") === Object.values(before).reduce((a, b) => a + b, 0), "total row count");

  db.exec(`
    DROP INDEX task_blocks_date;
    DROP INDEX calendar_events_date;
    DROP INDEX habit_logs_date;
    DROP INDEX habit_logs_habit;
  `);
  for (const d of DETAILS) {
    for (const c of SHARED) if (c !== "end_date" || d.endDate) db.exec(`ALTER TABLE ${d.table} DROP COLUMN ${c}`);
  }
  db.exec(`
    DROP INDEX calendar_items_src;
    ALTER TABLE calendar_items DROP COLUMN src_id;
    CREATE INDEX calendar_items_type_date ON calendar_items(type, date);
    CREATE INDEX calendar_items_date ON calendar_items(date);
    CREATE UNIQUE INDEX task_blocks_item ON task_blocks(item_id);
    CREATE UNIQUE INDEX calendar_events_item ON calendar_events(item_id);
    CREATE UNIQUE INDEX habit_logs_item ON habit_logs(item_id);
    CREATE INDEX habit_logs_habit ON habit_logs(habit_id);
    ${ITEM_VIEWS}
  `);
  for (const d of DETAILS) {
    db.exec(`
      CREATE TRIGGER ${d.table}_item_required BEFORE INSERT ON ${d.table} WHEN NEW.item_id IS NULL
        BEGIN SELECT RAISE(ABORT, '${d.table}.item_id is required'); END;
      CREATE TRIGGER ${d.table}_item_delete AFTER DELETE ON ${d.table}
        BEGIN DELETE FROM calendar_items WHERE id = OLD.item_id; END;
    `);
  }

  // Checks after the move: every old value is in its item, through the views.
  for (const d of DETAILS) {
    const rows = db
      .prepare(`SELECT id, date, end_date, start_time, end_time, status, created_at, updated_at FROM v_${d.table} ORDER BY id`)
      .all() as Row[];
    const old = snapshot[d.table];
    check(rows.length === old.length, `${d.table} view row count`);
    rows.forEach((r, i) => {
      for (const k of ["id", ...SHARED]) check(r[k] === old[i][k], `${d.table} #${String(old[i].id)} ${k}`);
    });
    check(
      n(db, `SELECT count(*) AS n FROM ${d.table} x JOIN calendar_items i ON i.id = x.item_id WHERE i.type != '${d.type}'`) === 0,
      `${d.table} item type`,
    );
  }
  check(db.prepare("PRAGMA foreign_key_check").all().length === 0, "foreign_key_check");
}
