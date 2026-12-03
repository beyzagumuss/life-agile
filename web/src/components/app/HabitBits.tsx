// Small shared pieces of the habit views (dashboard and the habit tabs). See openwiki/habits.md.
import type { HabitKind, HabitPeriod, HabitStats } from "@shared/types.ts";
import { Minus, Plus, Target } from "lucide-react";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { shortDate } from "@/lib/dates";
import { cn } from "@/lib/utils";

/** Short Turkish label for a member's habit goal. */
export function targetLabel(kind: HabitKind, period: HabitPeriod, count: number): string {
  if (kind === "bad") {
    if (count === 0) return "Hiç";
    return period === "day" ? `Günde ≤ ${count}` : period === "week" ? `Haftada ≤ ${count}` : `Ayda ≤ ${count}`;
  }
  if (period === "day" && count === 1) return "Her gün";
  return period === "day" ? `Günde ${count}` : period === "week" ? `Haftada ${count}` : `Ayda ${count}`;
}

/** Short unit for streak/record values: days ("g"), weeks ("h"), or months ("ay"). */
export function streakUnit(period: HabitPeriod): string {
  return period === "day" ? "g" : period === "week" ? "h" : "ay";
}

/** Label of the current target period. */
export function periodLabel(period: HabitPeriod): string {
  return period === "day" ? "Bugün" : period === "week" ? "Bu hafta" : "Bu ay";
}

const GOOD_PRESETS: { period: HabitPeriod; count: number; label: string }[] = [
  { period: "day", count: 1, label: "Her gün" },
  { period: "week", count: 3, label: "Haftada 3" },
  { period: "week", count: 2, label: "Haftada 2" },
  { period: "week", count: 1, label: "Haftada 1" },
  { period: "month", count: 2, label: "Ayda 2" },
  { period: "month", count: 1, label: "Ayda 1" },
];

const BAD_PRESETS: { period: HabitPeriod; count: number; label: string }[] = [
  { period: "day", count: 0, label: "Hiç" },
  { period: "week", count: 1, label: "Haftada ≤ 1" },
  { period: "week", count: 2, label: "Haftada ≤ 2" },
  { period: "month", count: 1, label: "Ayda ≤ 1" },
  { period: "month", count: 2, label: "Ayda ≤ 2" },
];

const PERIOD_OPT: { value: HabitPeriod; label: string }[] = [
  { value: "day", label: "Gün" },
  { value: "week", label: "Hafta" },
  { value: "month", label: "Ay" },
];

/** Popover picker for a user's personal habit target (period + count). */
export function HabitTargetPicker({
  kind,
  period,
  count,
  onChange,
}: {
  kind: HabitKind;
  period: HabitPeriod;
  count: number;
  onChange: (period: HabitPeriod, count: number) => void;
}) {
  const [open, setOpen] = useState(false);
  const presets = kind === "good" ? GOOD_PRESETS : BAD_PRESETS;
  const min = kind === "good" ? 1 : 0;
  const pick = (p: HabitPeriod, c: number) => {
    onChange(p, Math.max(min, Math.min(31, c)));
  };

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button
          type="button"
          title="Kişisel hedefini değiştir"
          className="inline-flex h-7 shrink-0 items-center gap-1 rounded-full border px-2.5 text-xs text-muted-foreground hover:bg-accent hover:text-foreground"
        >
          <Target className="size-3" />
          <span>{targetLabel(kind, period, count)}</span>
        </button>
      </PopoverTrigger>
      <PopoverContent align="end" className="w-64 space-y-3 p-3">
        <p className="text-xs font-medium text-muted-foreground">
          {kind === "good" ? "Kişisel hedefin" : "Kişisel limitin"}
        </p>
        <div className="flex flex-wrap gap-1">
          {presets.map((p) => {
            const active = p.period === period && p.count === count;
            return (
              <button
                key={`${p.period}-${p.count}`}
                type="button"
                onClick={() => {
                  pick(p.period, p.count);
                  setOpen(false);
                }}
                className={cn(
                  "rounded-md border px-2 py-1 text-xs",
                  active ? "border-primary bg-primary text-primary-foreground" : "hover:bg-accent",
                )}
              >
                {p.label}
              </button>
            );
          })}
        </div>
        <div className="space-y-2 border-t pt-2.5">
          <div className="grid grid-cols-3 gap-1">
            {PERIOD_OPT.map((opt) => (
              <button
                key={opt.value}
                type="button"
                onClick={() => pick(opt.value, count === 0 && kind === "good" ? 1 : count)}
                className={cn(
                  "rounded-md border py-1 text-xs",
                  period === opt.value ? "border-primary bg-primary/15 font-medium text-foreground" : "text-muted-foreground hover:bg-accent",
                )}
              >
                {opt.label}
              </button>
            ))}
          </div>
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs text-muted-foreground">{kind === "good" ? "Hedef sayı" : "En fazla"}</span>
            <div className="flex items-center gap-1">
              <Button type="button" variant="outline" size="icon" className="size-7" disabled={count <= min} onClick={() => pick(period, count - 1)} aria-label="Azalt">
                <Minus className="size-3.5" />
              </Button>
              <span className="w-7 text-center text-sm font-medium tabular-nums">{count}</span>
              <Button type="button" variant="outline" size="icon" className="size-7" disabled={count >= 31} onClick={() => pick(period, count + 1)} aria-label="Artır">
                <Plus className="size-3.5" />
              </Button>
            </div>
          </div>
        </div>
      </PopoverContent>
    </Popover>
  );
}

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

