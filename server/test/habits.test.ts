import assert from "node:assert/strict";
import { test } from "node:test";
import type { BadHabit } from "../../shared/types.ts";
import { habitStats } from "../src/domain/habits.ts";

const habit: BadHabit = { id: 1, name: "Sigara", color: "#ef4444", kind: "bad", archived: false, createdDate: "2026-09-01", sp: null };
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

test("good habit: streak, record, active days", async () => {
  const { motivationMessages } = await import("../src/domain/habits.ts");
  const good: BadHabit = { ...habit, id: 2, name: "Kitap", kind: "good" };
  const s = habitStats(good, ["2026-11-25", "2026-11-30", "2026-12-01", "2026-12-02"], today);
  assert.equal(s.streak, 3);
  assert.equal(s.loggedToday, true);
  assert.equal(s.longestStreak90, 3);
  assert.equal(s.activeDays30, 4);
  assert.match(motivationMessages([s])[0].text, /3 gündür Kitap hiç bırakmadın\. Bu senin en uzun serin\./);

  // Not logged today yet: the run up to yesterday is still alive.
  const y = habitStats(good, ["2026-11-30", "2026-12-01"], today);
  assert.equal(y.streak, 2);
  assert.equal(y.loggedToday, false);
  assert.match(motivationMessages([y])[0].text, /seriyi bozma/);

  assert.equal(habitStats(good, ["2026-11-29"], today).streak, 0);
});

test("bad habit motivation: clean run, fewer hours, nothing for a new habit", async () => {
  const { motivationMessages, logMinutes } = await import("../src/domain/habits.ts");
  assert.equal(logMinutes("10:00", "11:30"), 90);
  assert.equal(logMinutes("10:00", null), 0);
  assert.match(motivationMessages([habitStats(habit, ["2026-11-28"], today)])[0].text, /4 gündür Sigara yok/);
  assert.deepEqual(motivationMessages([habitStats({ ...habit, createdDate: "2026-11-25" }, [], today)]), []);
  // Wednesday: this week 1 h, last week Mon-Wed 3 h (Thursday is not counted).
  const s = habitStats(
    habit,
    [
      { date: "2026-11-23", minutes: 120 },
      { date: "2026-11-25", minutes: 60 },
      { date: "2026-11-26", minutes: 600 },
      { date: "2026-12-01", minutes: 30 },
      { date: "2026-12-02", minutes: 30 },
    ],
    today,
  );
  assert.equal(s.lastWeekToDate, 2);
  assert.equal(s.lastWeekToDateMinutes, 180);
  assert.equal(s.thisWeekMinutes, 60);
  assert.equal(motivationMessages([s])[0].text, "Bu hafta Sigara için sadece 1 saat. Geçen haftanın bu gününe göre %67 daha az.");
});
