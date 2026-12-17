// Pure helpers to rank habits by usage and predict matches during search.
import type { BadHabit } from "./types.ts";

const TR_FOLD: Record<string, string> = {
  ç: "c",
  ğ: "g",
  ı: "i",
  ö: "o",
  ş: "s",
  ü: "u",
};

/** Lowercases with Turkish rules and folds Turkish diacritics for forgiving search. */
export function normalizeHabitSearch(text: string): string {
  return text
    .toLocaleLowerCase("tr")
    .replace(/[çğıöşü]/g, (ch) => TR_FOLD[ch] ?? ch)
    .replace(/\s+/g, " ")
    .trim();
}

function totalLogs(h: BadHabit): number {
  let sum = 0;
  for (const n of Object.values(h.logCounts ?? {})) sum += n;
  return sum;
}

/** Sorts habits by most used for the given user, then total usage, then membership, then id. */
export function rankHabits(habits: BadHabit[], userId: number | null | undefined): BadHabit[] {
  return [...habits].sort((a, b) => {
    const au = userId != null ? (a.logCounts?.[userId] ?? 0) : 0;
    const bu = userId != null ? (b.logCounts?.[userId] ?? 0) : 0;
    if (au !== bu) return bu - au;
    const at = totalLogs(a);
    const bt = totalLogs(b);
    if (at !== bt) return bt - at;
    const am = userId != null && a.members.some((m) => m.userId === userId) ? 0 : 1;
    const bm = userId != null && b.members.some((m) => m.userId === userId) ? 0 : 1;
    return am - bm || a.id - b.id;
  });
}

function matchTier(name: string, query: string): number {
  const norm = normalizeHabitSearch(name);
  if (norm.startsWith(query)) return 0;
  const words = norm.split(" ");
  if (words.some((w) => w.startsWith(query))) return 1;
  if (norm.includes(query)) return 2;
  const tokens = query.split(" ");
  if (tokens.length > 1 && tokens.every((t) => norm.includes(t))) return 3;
  return -1;
}

/** Filters and ranks habits for predictive search, keeping usage order within each match tier. */
export function filterHabits(rankedHabits: BadHabit[], rawQuery: string): BadHabit[] {
  const query = normalizeHabitSearch(rawQuery);
  if (!query) return rankedHabits;
  const scored: { habit: BadHabit; tier: number; index: number }[] = [];
  for (let i = 0; i < rankedHabits.length; i++) {
    const habit = rankedHabits[i];
    const tier = matchTier(habit.name, query);
    if (tier >= 0) scored.push({ habit, tier, index: i });
  }
  scored.sort((a, b) => a.tier - b.tier || a.index - b.index);
  return scored.map((s) => s.habit);
}
