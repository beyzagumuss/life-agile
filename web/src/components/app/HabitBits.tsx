// Small shared pieces of the habit views (dashboard and the habit tabs). See openwiki/habits.md.
import type { HabitStats } from "@shared/types.ts";
import { shortDate } from "@/lib/dates";

/** Last 8 weeks as small bars; the current week is solid. */
export function WeekBars({ h }: { h: HabitStats }) {
  const max = Math.max(1, ...h.weekly.map((w) => w.count));
  return (
    <div className="flex h-9 items-end gap-0.5" aria-label="Son 8 hafta">
      {h.weekly.map((w, i) => (
        <div
          key={w.weekStart}
          title={`${shortDate(w.weekStart)} haftası: ${w.count}`}
          className="w-2 rounded-sm"
          style={{
            height: `${Math.max(8, (w.count / max) * 100)}%`,
            backgroundColor: w.count ? h.color : "var(--muted)",
            opacity: w.count ? (i === h.weekly.length - 1 ? 1 : 0.55) : 1,
          }}
        />
      ))}
    </div>
  );
}

