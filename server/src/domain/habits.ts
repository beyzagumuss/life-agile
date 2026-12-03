// Habit stats and motivation messages (pure). Definitions: openwiki/habits.md.
import type { BadHabit, HabitStats, MotivationMessage } from "../../../shared/types.ts";
import { addDays, daysBetween, weekStart, weekdayIndex } from "./time.ts";

const WEEKS = 8;
const WINDOW = 90;

/** One log: its local date and its length in minutes (0 without start and end time). */
export interface HabitLogLite {
  date: string;
  minutes: number;
}

/** Log length in minutes: end - start when both are set, else 0. */
export function logMinutes(startTime: string | null, endTime: string | null): number {
  if (!startTime || !endTime) return 0;
  const m = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5));
  return Math.max(0, m(endTime) - m(startTime));
}

/** Stats of one habit from its logs (or only their dates). Logs after today are ignored. */
export function habitStats(habit: BadHabit, logs: (string | HabitLogLite)[], todayDate: string): HabitStats {
  const items = logs.map((l) => (typeof l === "string" ? { date: l, minutes: 0 } : l)).filter((l) => l.date <= todayDate);
  const dates = items.map((l) => l.date).sort();
  const thisWeekStart = weekStart(todayDate);
  const lastWeekStart = addDays(thisWeekStart, -7);
  const lastWeekToDateEnd = addDays(lastWeekStart, weekdayIndex(todayDate));
  const count = (from: string, to: string) => dates.filter((d) => d >= from && d <= to).length;
  const minutes = (from: string, to: string) => items.filter((l) => l.date >= from && l.date <= to).reduce((s, l) => s + l.minutes, 0);

  const weekly = Array.from({ length: WEEKS }, (_, i) => {
    const start = addDays(thisWeekStart, -7 * (WEEKS - 1 - i));
    return { weekStart: start, count: count(start, addDays(start, 6)) };
  });

  const last = dates.at(-1);
  // Without logs the count starts on the day the habit was added (that day counts as clean).
  const cleanDays = last ? daysBetween(last, todayDate) : daysBetween(habit.createdDate, todayDate) + 1;

  // Window of the 90-day runs, starting not before the habit was added.
  // A log before the day the habit was added (filled in later) moves the start back to that log.
  const startDay = dates[0] && dates[0] < habit.createdDate ? dates[0] : habit.createdDate;
  let from = addDays(todayDate, -(WINDOW - 1));
  if (startDay > from) from = startDay;
  const days = [...new Set(dates)];
  let longestClean90 = 0;
  let longestStreak90 = 0;
  if (from <= todayDate) {
    const inWindow = days.filter((d) => d >= from);
    let prev = addDays(from, -1);
    for (const d of [...inWindow, addDays(todayDate, 1)]) {
      longestClean90 = Math.max(longestClean90, daysBetween(prev, d) - 1);
      prev = d;
    }
    let run = 0;
    let before = "";
    for (const d of inWindow) {
      run = before && daysBetween(before, d) === 1 ? run + 1 : 1;
      longestStreak90 = Math.max(longestStreak90, run);
      before = d;
    }
  }

  // Current streak: today counts when logged; else the run that ended yesterday is still alive.
  const daySet = new Set(days);
  const loggedToday = daySet.has(todayDate);
  let streak = 0;
  for (let d = loggedToday ? todayDate : addDays(todayDate, -1); daySet.has(d); d = addDays(d, -1)) streak++;

  return {
    habitId: habit.id,
    name: habit.name,
    color: habit.color,
    kind: habit.kind,
    thisWeek: count(thisWeekStart, todayDate),
    lastWeek: count(lastWeekStart, addDays(thisWeekStart, -1)),
    lastWeekToDate: count(lastWeekStart, lastWeekToDateEnd),
    thisWeekMinutes: minutes(thisWeekStart, todayDate),
    lastWeekToDateMinutes: minutes(lastWeekStart, lastWeekToDateEnd),
    last30: count(addDays(todayDate, -29), todayDate),
    weekly,
    cleanDays,
    longestClean90,
    everLogged: !!last,
    activeDays30: days.filter((d) => d >= addDays(todayDate, -29)).length,
    streak,
    loggedToday,
    longestStreak90,
  };
}

const hours = (min: number) => {
  const h = Math.round((min / 60) * 10) / 10;
  return `${String(h).replace(".", ",")} saat`;
};

/**
 * Motivation lines from one person's habit stats, best first. Only good news: a streak, a clean run,
 * or fewer bad logs (or hours) than last week to the same weekday. Empty when there is nothing good to say.
 */
export function motivationMessages(stats: HabitStats[]): MotivationMessage[] {
  const out: (MotivationMessage & { score: number })[] = [];
  for (const s of stats) {
    const base = { habitId: s.habitId, kind: s.kind };
    if (s.kind === "good") {
      if (s.streak >= 2 && s.loggedToday) {
        const record = s.streak >= 3 && s.streak >= s.longestStreak90;
        out.push({
          ...base,
          id: `good-streak:${s.habitId}:${s.streak}`,
          text: `İyi gidiyorsun! ${s.streak} gündür ${s.name} hiç bırakmadın.${record ? " Bu senin en uzun serin." : ""}`,
          score: 100 + s.streak,
        });
      } else if (s.streak >= 2) {
        out.push({
          ...base,
          id: `good-keep:${s.habitId}:${s.streak}`,
          text: `${s.name} serin ${s.streak} gün. Bugün de yap, seriyi bozma.`,
          score: 90 + s.streak,
        });
      } else if (s.thisWeek > s.lastWeekToDate && s.thisWeek >= 2) {
        out.push({
          ...base,
          id: `good-week:${s.habitId}:${s.thisWeek}`,
          text: `Bu hafta ${s.thisWeek} kez ${s.name}. Geçen haftanın bu gününe göre ${s.thisWeek - s.lastWeekToDate} fazla.`,
          score: 60 + s.thisWeek,
        });
      }
      continue;
    }
    // Bad habit: a clean run (only after at least one log, so a new habit does not brag), or less than last week.
    if (s.cleanDays >= 2 && s.everLogged) {
      out.push({
        ...base,
        id: `bad-clean:${s.habitId}:${s.cleanDays}`,
        text: `${s.cleanDays} gündür ${s.name} yok. Harika gidiyorsun!`,
        score: 95 + s.cleanDays,
      });
    } else if (s.lastWeekToDateMinutes > 0 && s.thisWeekMinutes < s.lastWeekToDateMinutes) {
      const less = Math.round((1 - s.thisWeekMinutes / s.lastWeekToDateMinutes) * 100);
      out.push({
        ...base,
        id: `bad-hours:${s.habitId}:${s.thisWeekMinutes}`,
        text: `Bu hafta ${s.name} için sadece ${hours(s.thisWeekMinutes)}. Geçen haftanın bu gününe göre %${less} daha az.`,
        score: 70 + less / 10,
      });
    } else if (s.lastWeekToDate > 0 && s.thisWeek < s.lastWeekToDate) {
      out.push({
        ...base,
        id: `bad-week:${s.habitId}:${s.thisWeek}`,
        text: `Bu hafta ${s.name} ${s.thisWeek} kez. Geçen haftanın bu gününe göre ${s.lastWeekToDate - s.thisWeek} daha az.`,
        score: 65 + (s.lastWeekToDate - s.thisWeek),
      });
    }
  }
  return out.sort((a, b) => b.score - a.score).map(({ score: _score, ...m }) => m);
}
