// Bad habit stats (pure). Definitions: openwiki/habits.md.
import type { BadHabit, HabitStats } from "../../../shared/types.ts";
import { addDays, daysBetween, weekStart } from "./time.ts";

const WEEKS = 8;
const WINDOW = 90;

/** Stats of one habit from its log dates. Logs after today are ignored. */
export function habitStats(habit: BadHabit, logDates: string[], todayDate: string): HabitStats {
  const dates = logDates.filter((d) => d <= todayDate).sort();
  const thisWeekStart = weekStart(todayDate);
  const count = (from: string, to: string) => dates.filter((d) => d >= from && d <= to).length;

  const weekly = Array.from({ length: WEEKS }, (_, i) => {
    const start = addDays(thisWeekStart, -7 * (WEEKS - 1 - i));
    return { weekStart: start, count: count(start, addDays(start, 6)) };
  });

  const last = dates.at(-1);
  // Without logs the count starts on the day the habit was added (that day counts as clean).
  const cleanDays = last ? daysBetween(last, todayDate) : daysBetween(habit.createdDate, todayDate) + 1;

  // Longest gap without a log in the window, starting not before the habit was added.
  let from = addDays(todayDate, -(WINDOW - 1));
  if (habit.createdDate > from) from = habit.createdDate;
  let longestClean90 = 0;
  if (from <= todayDate) {
    const inWindow = [...new Set(dates.filter((d) => d >= from))];
    let prev = addDays(from, -1);
    for (const d of [...inWindow, addDays(todayDate, 1)]) {
      longestClean90 = Math.max(longestClean90, daysBetween(prev, d) - 1);
      prev = d;
    }
  }

  return {
    habitId: habit.id,
    userId: habit.userId,
    name: habit.name,
    color: habit.color,
    thisWeek: count(thisWeekStart, todayDate),
    lastWeek: count(addDays(thisWeekStart, -7), addDays(thisWeekStart, -1)),
    last30: count(addDays(todayDate, -29), todayDate),
    weekly,
    cleanDays,
    longestClean90,
  };
}
