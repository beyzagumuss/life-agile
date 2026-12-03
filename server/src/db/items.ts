// Writes of calendar items (schema v17). A task part, an event or a habit log is one calendar_items row
// (date, end date, times, status) plus its detail row. Read them through the views v_task_blocks,
// v_calendar_events and v_habit_logs. A detail delete removes its item by a trigger. See openwiki/data-model.md.
import type { MarkStatus } from "../../../shared/types.ts";
import { nowIso, type DB } from "./db.ts";

export type ItemType = "part" | "event" | "habit";

export const DETAIL_TABLE: Record<ItemType, string> = { part: "task_blocks", event: "calendar_events", habit: "habit_logs" };

export interface ItemFields {
  date: string;
  endDate?: string | null;
  startTime?: string | null;
  endTime?: string | null;
  status?: MarkStatus;
  /** SP of an event or a habit log (task parts use the task SP). */
  sp?: number | null;
}

/** Inserts the shared row and returns its id; insert the detail row with this item_id next (in the same transaction). */
export function insertItem(db: DB, type: ItemType, f: ItemFields, now = nowIso()): number {
  const res = db
    .prepare(
      `INSERT INTO calendar_items (type, date, end_date, start_time, end_time, status, sp, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .run(type, f.date, f.endDate ?? null, f.startTime ?? null, f.endTime ?? null, f.status ?? "planned", f.sp ?? null, now, now);
  return Number(res.lastInsertRowid);
}

const COLUMN: Record<keyof ItemFields, string> = {
  date: "date",
  endDate: "end_date",
  startTime: "start_time",
  endTime: "end_time",
  status: "status",
  sp: "sp",
};

/** Changes the given shared fields (and updated_at) of the item of one detail row. */
export function updateItem(db: DB, type: ItemType, detailId: number, patch: Partial<ItemFields>, now = nowIso()): void {
  const keys = (Object.keys(patch) as (keyof ItemFields)[]).filter((k) => patch[k] !== undefined);
  const sets = [...keys.map((k) => `${COLUMN[k]} = ?`), "updated_at = ?"];
  db.prepare(`UPDATE calendar_items SET ${sets.join(", ")} WHERE id = (SELECT item_id FROM ${DETAIL_TABLE[type]} WHERE id = ?)`).run(
    ...keys.map((k) => (patch[k] ?? null) as string | number | null),
    now,
    detailId,
  );
}
