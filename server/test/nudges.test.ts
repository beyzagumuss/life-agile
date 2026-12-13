import assert from "node:assert/strict";
import { test } from "node:test";
import type { MarkStatus } from "../../shared/types.ts";
import { openDb, type DB } from "../src/db/db.ts";
import { insertItem } from "../src/db/items.ts";
import { getPrefs, setAssignees, touchSeen } from "../src/db/repo.ts";
import { eveningText, eveningTime, idleText, isIdle, summaryTime } from "../src/domain/nudges.ts";
import { tick } from "../src/jobs/scheduler.ts";

const DAY = "2026-12-02"; // Wednesday
const at = (time: string) => ({ date: DAY, time, weekday: 2 });

function setup(): DB {
  const db = openDb(":memory:");
  db.prepare("INSERT INTO users (email, name) VALUES ('a@x', 'A')").run();
  return db;
}

function addPart(db: DB, title: string, start: string | null, end: string | null, status = "planned"): void {
  const id = Number(db.prepare("INSERT INTO tasks (title) VALUES (?)").run(title).lastInsertRowid);
  setAssignees(db, id, [1]);
  const item = insertItem(db, "part", { date: DAY, startTime: start, endTime: end, status: status as MarkStatus });
  db.prepare("INSERT INTO task_blocks (task_id, item_id) VALUES (?, ?)").run(id, item);
}

const sent = (db: DB) => (db.prepare("SELECT key FROM sent_notifications ORDER BY key").all() as { key: string }[]).map((r) => r.key);

test("nudge times and texts", () => {
  assert.equal(summaryTime(["09:00", null, "05:00"]), "04:45");
  assert.equal(summaryTime([null]), "08:30");
  assert.equal(summaryTime(["00:10"]), "00:00");
  assert.equal(eveningTime("23:00"), "22:30");
  const now = Date.parse("2026-12-02T12:00:00Z");
  assert.equal(isIdle(null, now), false);
  assert.equal(isIdle("2026-12-02T09:00:00Z", now), true);
  assert.equal(isIdle("2026-12-02T09:01:00Z", now), false);
  assert.equal(eveningText({ open: 0, unmarked: 0, done: 0 }).title, "Bugün ne yaptın?");
  assert.equal(eveningText({ open: 2, unmarked: 1, done: 1 }).title, "Günü kapat");
  assert.equal(idleText({ open: 2, unmarked: 1, done: 0 }).title, "İşaretlenmemiş işler var");
});

test("new prefs: defaults and task reminder 10 min", () => {
  const db = setup();
  assert.deepEqual(getPrefs(db, 1), {
    planningReminder: true,
    dailySummary: true,
    taskReminderMin: 10,
    partnerChanges: true,
    nudges: true,
    bedtime: "23:00",
  });
});

test("daily summary 15 min before the first timed item, reminders, no 'yapıldı mı?', evening", async () => {
  const db = setup();
  addPart(db, "Koşu", "05:00", "06:00");
  addPart(db, "Alışveriş", null, null);

  await tick(db, ":memory:", at("04:44"));
  assert.deepEqual(sent(db), []);
  await tick(db, ":memory:", at("04:45"));
  assert.deepEqual(sent(db), ["daily:2026-12-02:1"]);
  await tick(db, ":memory:", at("04:50")); // 10 min before the start
  assert.ok(sent(db).includes("block:1:2026-12-02:1"));
  await tick(db, ":memory:", at("06:30"));
  assert.ok(!sent(db).some((k) => k.startsWith("unmarked:")));
  await tick(db, ":memory:", at("22:30"));
  assert.ok(sent(db).includes("evening:2026-12-02:1"));
});

test("empty day: nudge at 08:30; marked item: no unmarked nudge", async () => {
  const db = setup();
  await tick(db, ":memory:", at("08:30"));
  assert.deepEqual(sent(db), ["daily:2026-12-02:1"]);

  const db2 = setup();
  addPart(db2, "Ders", "09:00", "10:00", "done");
  await tick(db2, ":memory:", at("10:30"));
  assert.ok(!sent(db2).some((k) => k.startsWith("unmarked:")));
});

test("idle nudge: after 3 h without a visit, once in each 3 h slot of the day hours", async () => {
  const db = setup();
  touchSeen(db, 1, new Date(Date.now() - 4 * 3_600_000));
  await tick(db, ":memory:", at("09:59"));
  assert.ok(!sent(db).some((k) => k.startsWith("idle:")));
  await tick(db, ":memory:", at("10:30"));
  await tick(db, ":memory:", at("12:00"));
  assert.deepEqual(sent(db).filter((k) => k.startsWith("idle:")), ["idle:2026-12-02:0:1"]);
  await tick(db, ":memory:", at("13:00"));
  await tick(db, ":memory:", at("20:59"));
  assert.deepEqual(sent(db).filter((k) => k.startsWith("idle:")), ["idle:2026-12-02:0:1", "idle:2026-12-02:1:1", "idle:2026-12-02:3:1"]);

  const db2 = setup();
  touchSeen(db2, 1);
  await tick(db2, ":memory:", at("12:00"));
  assert.ok(!sent(db2).some((k) => k.startsWith("idle:")));
});

test("planned good habit: reminder before the start, no 'yapıldı mı?' after the end", async () => {
  const db = setup();
  db.prepare("INSERT INTO bad_habits (name, color, user_id, kind) VALUES ('Spor', '#10b981', 1, 'good')").run();
  const item = insertItem(db, "habit", { date: DAY, startTime: "18:00", endTime: "19:00", status: "planned" });
  db.prepare("INSERT INTO habit_logs (habit_id, user_id, item_id) VALUES (1, 1, ?)").run(item);
  await tick(db, ":memory:", at("17:50"));
  assert.ok(sent(db).includes("habit:1:2026-12-02:1"));
  await tick(db, ":memory:", at("19:30"));
  assert.ok(!sent(db).some((k) => k.startsWith("unmarked:")));
});
