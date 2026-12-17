import assert from "node:assert/strict";
import { test } from "node:test";
import type { BadHabit } from "../../shared/types.ts";
import { habitStats } from "../src/domain/habits.ts";

const habit: BadHabit = { id: 1, name: "Sigara", color: "#ef4444", kind: "bad", archived: false, createdDate: "2026-09-01", sp: null, counter: false, members: [] };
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

test("weekly and monthly targets: period progress, streaks, and motivation", async () => {
  const { motivationMessages } = await import("../src/domain/habits.ts");
  const book: BadHabit = { ...habit, id: 3, name: "Kitap okuma", kind: "good" };
  // Target: 2 times per week. Met in weeks 2026-11-16, 2026-11-23, and 2026-11-30 (3-week streak).
  const w = habitStats(
    book,
    ["2026-11-17", "2026-11-19", "2026-11-24", "2026-11-28", "2026-11-30", "2026-12-02"],
    today,
    { targetPeriod: "week", targetCount: 2, joinedDate: "2026-11-01" },
  );
  assert.equal(w.targetPeriod, "week");
  assert.equal(w.targetCount, 2);
  assert.equal(w.periodDone, 2);
  assert.equal(w.periodMet, true);
  assert.equal(w.streak, 3);
  assert.equal(w.longestStreak90, 3);
  assert.match(motivationMessages([w])[0].text, /3 haftadır Kitap okuma hedefini tutturuyorsun/);

  // Same logs, different person with target 3 times per week: current week not met yet, streak = 0.
  const w3 = habitStats(
    book,
    ["2026-11-17", "2026-11-19", "2026-11-24", "2026-11-28", "2026-11-30", "2026-12-02"],
    today,
    { targetPeriod: "week", targetCount: 3, joinedDate: "2026-11-01" },
  );
  assert.equal(w3.periodDone, 2);
  assert.equal(w3.periodMet, false);
  assert.equal(w3.streak, 0);

  // Target: 1 time per month. Met in Oct, Nov, and Dec -> 3-month streak.
  const m = habitStats(book, ["2026-10-10", "2026-11-15", "2026-12-01"], today, {
    targetPeriod: "month",
    targetCount: 1,
    joinedDate: "2026-10-01",
  });
  assert.equal(m.periodDone, 1);
  assert.equal(m.periodMet, true);
  assert.equal(m.streak, 3);
  assert.match(motivationMessages([m])[0].text, /3 aydır Kitap okuma hedefini tutturuyorsun/);
});

test("per-person habit membership: stats only include habits the user tracks", async () => {
  const { openDb } = await import("../src/db/db.ts");
  const { activeHabitStats } = await import("../src/domain/metrics.ts");
  const db = openDb(":memory:");
  const u1 = Number(db.prepare("INSERT INTO users (email, name, color) VALUES ('a@test', 'A', '#3b82f6')").run().lastInsertRowid);
  const u2 = Number(db.prepare("INSERT INTO users (email, name, color) VALUES ('b@test', 'B', '#ec4899')").run().lastInsertRowid);
  const h1 = Number(db.prepare("INSERT INTO bad_habits (name, color, user_id, kind) VALUES ('Medya', '#ef4444', ?, 'bad')").run(u2).lastInsertRowid);
  db.prepare("INSERT INTO habit_members (habit_id, user_id, target_period, target_count, joined_date) VALUES (?, ?, 'day', 0, '2026-11-30')").run(h1, u2);
  // User 1 is NOT a member of Medya -> must not appear in user 1's stats.
  assert.equal(activeHabitStats(db, today, u1).length, 0);
  // User 2 IS a member of Medya -> appears with cleanDays counted from joined_date.
  const u2Stats = activeHabitStats(db, today, u2);
  assert.equal(u2Stats.length, 1);
  assert.equal(u2Stats[0].name, "Medya");
  assert.equal(u2Stats[0].cleanDays, 3);
  db.close();
});

test("duration-based habit targets (minutes/hours per period)", async () => {
  const { motivationMessages } = await import("../src/domain/habits.ts");
  const study: BadHabit = { ...habit, id: 4, name: "İngilizce", kind: "good" };
  // Target: 3 hours (180 min) per week. Met in previous week (200 min) and this week (180 min) -> 2-week streak.
  const s = habitStats(
    study,
    [
      { date: "2026-11-24", minutes: 90 },
      { date: "2026-11-27", minutes: 110 },
      { date: "2026-12-01", minutes: 120 },
      { date: "2026-12-02", minutes: 60 },
    ],
    today,
    { targetPeriod: "week", targetCount: 180, targetUnit: "minutes", joinedDate: "2026-11-01" },
  );
  assert.equal(s.targetUnit, "minutes");
  assert.equal(s.periodDone, 180);
  assert.equal(s.periodMet, true);
  assert.equal(s.streak, 2);
  assert.match(motivationMessages([s])[0].text, /2 haftadır İngilizce hedefini tutturuyorsun/);

  // Bad habit with 2-hour (120 min) weekly limit: 150 min exceeds the limit.
  const screen: BadHabit = { ...habit, id: 5, name: "Ekran", kind: "bad" };
  const b = habitStats(
    screen,
    [
      { date: "2026-12-01", minutes: 90 },
      { date: "2026-12-02", minutes: 60 },
    ],
    today,
    { targetPeriod: "week", targetCount: 120, targetUnit: "minutes", joinedDate: "2026-11-01" },
  );
  assert.equal(b.periodDone, 150);
  assert.equal(b.periodMet, false);
});

test("counter habits sum log quantities across week, 30 days, and period", () => {
  const cHabit: BadHabit = { ...habit, id: 6, name: "Sigara", kind: "bad", counter: true };
  const s = habitStats(
    cHabit,
    [
      { date: "2026-11-30", minutes: 0, quantity: 3 },
      { date: "2026-12-02", minutes: 0, quantity: 5 },
    ],
    today,
    { targetPeriod: "day", targetCount: 4, targetUnit: "count", joinedDate: "2026-11-01" },
  );
  assert.equal(s.thisWeek, 8);
  assert.equal(s.last30, 8);
  assert.equal(s.periodDone, 5);
  assert.equal(s.periodMet, false);
});

test("habitStats: daily grid from a Monday 18 weeks back, totals and missed days", () => {
  const good: BadHabit = { ...habit, id: 3, name: "Yürüyüş", kind: "good", createdDate: "2026-11-28" };
  const s = habitStats(good, ["2026-11-28", "2026-11-30", "2026-11-30", "2026-12-02"], today);
  assert.equal(s.dailyFrom, "2026-08-03");
  assert.equal(s.daily.length, 122);
  assert.deepEqual(s.daily.slice(-5), [1, 0, 2, 0, 1]);
  assert.equal(s.totalDone, 4);
  assert.equal(s.startDate, "2026-11-28");
  assert.equal(s.missedPeriods, 2);
});

test("overnight habit logs: logMinutes, cleanSpan endDate, and auto-SP", async () => {
  const { logMinutes } = await import("../src/domain/habits.ts");
  const { spFromDuration } = await import("../../shared/sp.ts");
  const { cleanSpan } = await import("../src/domain/blocks.ts");

  assert.equal(logMinutes("23:00", "01:00", "2026-12-14", "2026-12-15"), 120);
  const span = cleanSpan("2026-12-14", null, "23:00", "01:00");
  assert.deepEqual(span, { endDate: "2026-12-15", start: "23:00", end: "01:00" });
  assert.equal(spFromDuration(span.start, span.end, "2026-12-14", span.endDate), 3);
});

test("rankHabits orders by user usage, then total usage, then membership", async () => {
  const { rankHabits } = await import("../../shared/habits.ts");
  const mk = (id: number, name: string, logCounts: Record<number, number>, memberIds: number[] = []): BadHabit => ({
    ...habit,
    id,
    name,
    kind: "good",
    logCounts,
    members: memberIds.map((userId) => ({ userId, targetPeriod: "day", targetCount: 1, targetUnit: "count", joinedDate: "2026-11-01" })),
  });
  const list = [
    mk(1, "Meditasyon", { 1: 1, 2: 10 }, [1, 2]),
    mk(2, "Yürüyüş", { 1: 5 }, [1]),
    mk(3, "Kitap okuma", { 1: 3, 2: 2 }, [1]),
    mk(4, "Su içme", { 2: 4 }, [2]),
    mk(5, "Esneme", {}, [1]),
  ];
  assert.deepEqual(
    rankHabits(list, 1).map((h) => h.name),
    ["Yürüyüş", "Kitap okuma", "Meditasyon", "Su içme", "Esneme"],
  );
  assert.deepEqual(
    rankHabits(list, 2).map((h) => h.name),
    ["Meditasyon", "Su içme", "Kitap okuma", "Yürüyüş", "Esneme"],
  );
});

test("filterHabits folds Turkish diacritics and prioritizes prefix matches", async () => {
  const { filterHabits } = await import("../../shared/habits.ts");
  const list: BadHabit[] = [
    { ...habit, id: 1, name: "Akşam yürüyüşü", kind: "good" },
    { ...habit, id: 2, name: "Yürüyüş", kind: "good" },
    { ...habit, id: 3, name: "Kitap okuma", kind: "good" },
    { ...habit, id: 4, name: "Ilık duş", kind: "good" },
  ];
  assert.deepEqual(
    filterHabits(list, "yuruyus").map((h) => h.name),
    ["Yürüyüş", "Akşam yürüyüşü"],
  );
  assert.deepEqual(
    filterHabits(list, "ilik dus").map((h) => h.name),
    ["Ilık duş"],
  );
  assert.equal(filterHabits(list, "").length, 4);
});
