import assert from "node:assert/strict";
import { test } from "node:test";
import type { BadHabit } from "../../shared/types.ts";
import { habitStats } from "../src/domain/habits.ts";

const habit: BadHabit = { id: 1, name: "Sigara", color: "#ef4444", userId: 1, archived: false, createdDate: "2026-09-01" };
// 2026-12-02 is a Wednesday; its week starts on Monday 2026-11-30.
const today = "2026-12-02";

test("habit stats: week counts, 30 days, weekly series", () => {
  const s = habitStats(habit, ["2026-11-29", "2026-11-30", "2026-12-02", "2026-12-02", "2026-11-23", "2026-12-05"], today);
  assert.equal(s.thisWeek, 3); // 30th and two logs today; the 5th is in the future
  assert.equal(s.lastWeek, 2); // 23rd (Monday) and 29th (Sunday)
  assert.equal(s.last30, 5);
  assert.equal(s.weekly.length, 8);
  assert.deepEqual(s.weekly.at(-1), { weekStart: "2026-11-30", count: 3 });
  assert.deepEqual(s.weekly.at(-2), { weekStart: "2026-11-23", count: 2 });
  assert.equal(s.cleanDays, 0);
});

test("habit stats: clean days and longest clean run", () => {
  const s = habitStats(habit, ["2026-11-20", "2026-11-28"], today);
  assert.equal(s.cleanDays, 4);
  // Window starts 2026-09-04 (90 days); the gap until 2026-11-20 is the longest: 77 days.
  assert.equal(s.longestClean90, 77);
});

test("habit stats: no logs counts from the day the habit was added", () => {
  const s = habitStats({ ...habit, createdDate: "2026-11-30" }, [], today);
  assert.equal(s.cleanDays, 3);
  assert.equal(s.longestClean90, 3);
  assert.equal(s.thisWeek, 0);
});
