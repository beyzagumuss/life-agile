import type { HabitStats, Metrics } from "@shared/types.ts";
import { Circle, CircleCheck, Flame, Sparkles } from "lucide-react";
import { addDays, daysBetween, shortDate } from "@/lib/dates";
import { useStore } from "@/lib/store";
import { cn } from "@/lib/utils";
import { UserAvatar } from "./common";
import { fmtMinutes, periodLabel, progressText, targetLabel } from "./HabitBits";

type Recurring = Metrics["recurring"][number];

const MONTHS = ["Oca", "Şub", "Mar", "Nis", "May", "Haz", "Tem", "Ağu", "Eyl", "Eki", "Kas", "Ara"];
const WEEKDAYS = ["Pzt", "Sal", "Çar", "Per", "Cum", "Cts", "Paz"];

const PERIOD_UNIT = { day: "gün", week: "hafta", month: "ay" } as const;

const mix = (color: string, pct: number, base = "transparent") => `color-mix(in oklab, ${color} ${pct}%, ${base})`;
const soft = (color: string) => mix(color, 40, "var(--muted-foreground)");
export function DayGrid({
  from,
  count,
  color,
  level,
  miss,
  start,
  label,
}: {
  from: string;
  count: number;
  color: string;
  level: (i: number) => number;
  miss?: (i: number) => boolean;
  start?: string;
  label: (i: number, date: string) => string;
}) {
  const firstIdx = start && start > from ? Math.min(count, daysBetween(from, start)) : 0;
  const last = addDays(from, count - 1);
  const months: { key: string; first: string; last: string; colStart: string; cols: number }[] = [];
  for (let d = from; d <= last; d = addDays(d, 1)) {
    const key = d.slice(0, 7);
    const m = months.at(-1);
    if (m && m.key === key) m.last = d;
    else months.push({ key, first: d, last: d, colStart: "", cols: 0 });
  }
  for (const m of months) {
    m.colStart = addDays(m.first, -((new Date(`${m.first}T00:00:00Z`).getUTCDay() + 6) % 7));
    m.cols = Math.floor(daysBetween(m.colStart, m.last) / 7) + 1;
  }
  const cell = (date: string) => {
    const i = daysBetween(from, date);
    if (i < firstIdx) return <span key={date} className="size-[11px] rounded-[2px] bg-muted/50" title={shortDate(date)} />;
    const v = level(i);
    const missed = !v && miss?.(i);
    return (
      <span
        key={date}
        style={{
          backgroundColor: v
            ? mix(soft(color), Math.round(35 + 65 * Math.min(1, v)), "var(--muted)")
            : missed
              ? mix(soft(color), 22, "var(--muted)")
              : undefined,
          boxShadow: i === count - 1 ? "inset 0 0 0 1.5px var(--foreground)" : undefined,
        }}
        className={cn("size-[11px] rounded-[2px]", !v && !missed && "bg-muted")}
        title={label(i, date)}
      />
    );
  };
  return (
    <div className="flex w-max max-w-full gap-1.5">
      <div className="grid shrink-0 grid-rows-[12px_repeat(7,11px)] gap-[2px] text-[9px] leading-[11px] text-muted-foreground">
        <span />
        {WEEKDAYS.map((d) => (
          <span key={d}>{d}</span>
        ))}
      </div>
      <div
        ref={(el) => {
          if (el) el.scrollLeft = el.scrollWidth;
        }}
        className="flex min-w-0 gap-2 overflow-x-auto [scrollbar-width:none]"
      >
        {months.map((m) => (
          <div key={m.key} className="shrink-0">
            <p className="h-3 text-[9px] leading-[11px] whitespace-nowrap text-muted-foreground">
              {m.cols > 1 || m.key === months.at(-1)?.key ? MONTHS[Number(m.key.slice(5, 7)) - 1] : ""}
            </p>
            <div
              className="mt-[2px] grid grid-flow-col grid-rows-[repeat(7,11px)] gap-[2px]"
              style={{ gridTemplateColumns: `repeat(${m.cols}, 11px)` }}
            >
              {Array.from({ length: m.cols * 7 }, (_, k) => {
                const date = addDays(m.colStart, k);
                return date < m.first || date > m.last ? <span key={date} /> : cell(date);
              })}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

function Stat({ label, value, tone, title }: { label: string; value: React.ReactNode; tone?: string; title?: string }) {
  return (
    <div title={title}>
      <p>{label}</p>
      <p className={cn("flex items-center gap-1 text-base font-semibold text-foreground", tone)}>{value}</p>
    </div>
  );
}

function Stats({ children }: { children: React.ReactNode }) {
  return <div className="flex flex-wrap items-end gap-x-4 gap-y-2 text-xs text-muted-foreground tabular-nums">{children}</div>;
}

function CardShell({
  color,
  title,
  badge,
  right,
  children,
  className,
}: {
  color: string;
  title: string;
  badge?: React.ReactNode;
  right?: React.ReactNode;
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <div className={cn("space-y-3 rounded-lg border p-3", className)}>
      <div className="flex items-center gap-2">
        <span className="size-2 shrink-0 rounded-full" style={{ backgroundColor: soft(color) }} />
        <span className="min-w-0 truncate text-sm font-medium">{title}</span>
        {badge}
        <span className="ml-auto" />
        {right}
      </div>
      {children}
    </div>
  );
}

function TodayMark({ done, text, title }: { done: boolean; text?: string; title: string }) {
  return (
    <span className="flex shrink-0 items-center gap-1 text-xs tabular-nums text-muted-foreground" title={title}>
      {text}
      {done ? <CircleCheck className="size-4 text-emerald-600" /> : <Circle className="size-4" />}
    </span>
  );
}

function Members({ habitId }: { habitId: number }) {
  const { state } = useStore();
  const def = state.habits.find((x) => x.id === habitId);
  if (!def) return null;
  return (
    <span className="flex shrink-0 -space-x-1">
      {def.members.map((m) => {
        const u = state.users.find((x) => x.id === m.userId);
        return u ? <UserAvatar key={u.id} user={u} className="size-4 text-[8px] ring-1 ring-background" /> : null;
      })}
    </span>
  );
}
export function HabitBody({ h, person }: { h: HabitStats; person: number | null }) {
  const good = h.kind === "good";
  const unit = PERIOD_UNIT[h.targetPeriod];
  const goal = Math.max(1, h.targetCount);
  const since = daysBetween(h.startDate, addDays(h.dailyFrom, h.daily.length - 1)) + 1;
  const showGoal = person != null && (good || h.targetCount > 0);
  const dayGoal = h.targetPeriod === "day";
  const window = h.targetPeriod === "month" ? "3 ay" : "90 gün";
  const mins = h.targetUnit === "minutes";
  const amount = (n: number) => (mins ? fmtMinutes(n) : `${n} kez`);
  return (
    <div className="flex flex-wrap items-end gap-x-6 gap-y-3">
      <DayGrid
        from={h.dailyFrom}
        count={h.daily.length}
        color={h.color}
        start={h.startDate}
        level={(i) =>
          h.daily[i] ? (good && dayGoal ? Math.min(1, h.daily[i] / goal) : Math.min(1, 0.5 + h.daily[i] / (mins ? 240 : 4))) : 0
        }
        miss={good && dayGoal ? (i) => i < h.daily.length - 1 : undefined}
        label={(i, date) => `${shortDate(date)}: ${h.daily[i] ? amount(h.daily[i]) : good ? "yapılmadı" : "temiz"}`}
      />
      <Stats>
        {good ? (
          <>
            {showGoal && !dayGoal && (
              <Stat
                label={periodLabel(h.targetPeriod)}
                value={progressText(h.periodDone, h.targetCount, h.targetUnit)}
                tone={h.periodMet ? "text-emerald-600" : undefined}
              />
            )}
            <Stat
              label="Seri"
              value={
                <>
                  <Flame className="size-3.5" /> {h.streak} {unit}
                </>
              }
              tone={h.streak ? "text-orange-500" : "text-muted-foreground"}
              title={`Rekor: ${h.longestStreak90} ${unit}`}
            />
            <Stat label="Başlayalı" value={`${since} gün`} />
            <Stat label="Toplam" value={`${h.totalDone} kez`} />
            <Stat
              label={dayGoal ? "Boş geçen" : "Eksik kalan"}
              value={`${h.missedPeriods} ${unit}`}
              tone={h.missedPeriods ? "text-red-500/80" : undefined}
              title={`Hedefin tutmadığı ${unit} sayısı (son ${window})`}
            />
          </>
        ) : (
          <>
            <Stat
              label="Temiz"
              value={
                <>
                  <Sparkles className="size-3.5" /> {h.cleanDays} gün
                </>
              }
              tone="text-emerald-600"
              title={`Son 90 günde en uzun temiz seri: ${h.longestClean90} gün`}
            />
            {showGoal && (
              <Stat
                label={periodLabel(h.targetPeriod)}
                value={progressText(h.periodDone, h.targetCount, h.targetUnit)}
                tone={h.periodMet ? "text-emerald-600" : "text-red-500/80"}
                title={`Sınır: ${targetLabel(h.kind, h.targetPeriod, h.targetCount, h.targetUnit)}`}
              />
            )}
            <Stat label="Bu hafta" value={`${h.thisWeek} kez`} title={`Geçen hafta bu güne kadar: ${h.lastWeekToDate}`} />
            <Stat label="30 gün" value={`${h.last30} kez`} />
            {showGoal && (
              <Stat
                label="Sınır aşımı"
                value={`${h.missedPeriods} ${unit}`}
                tone={h.missedPeriods ? "text-red-500/80" : undefined}
                title={`Sınırın aşıldığı ${unit} sayısı (son ${window})`}
              />
            )}
          </>
        )}
      </Stats>
    </div>
  );
}

export function HabitCard({
  h,
  person,
  className,
  children,
}: {
  h: HabitStats;
  person: number | null;
  className?: string;
  children?: React.ReactNode;
}) {
  const good = h.kind === "good";
  const showGoal = person != null && (good || h.targetCount > 0);
  return (
    <CardShell
      className={className}
      color={h.color}
      title={h.name}
      badge={
        showGoal ? (
          <span className="shrink-0 rounded-full bg-muted px-1.5 py-0.5 text-[10px] text-muted-foreground">
            {targetLabel(h.kind, h.targetPeriod, h.targetCount, h.targetUnit)}
          </span>
        ) : (
          <Members habitId={h.habitId} />
        )
      }
      right={
        good ? (
          <TodayMark done={h.loggedToday} title={h.loggedToday ? "Bugün yapıldı" : "Bugün henüz yapılmadı"} />
        ) : (
          <span className={cn("shrink-0 text-xs tabular-nums", h.loggedToday ? "text-red-500" : "text-emerald-600")}>
            {h.loggedToday ? "Bugün kayıt var" : "Bugün temiz"}
          </span>
        )
      }
    >
      <HabitBody h={h} person={person} />
      {children}
    </CardShell>
  );
}
export function RecurringBody({ r, color }: { r: Recurring; color: string }) {
  const last = r.days.length - 1;
  const since = r.firstDate ? daysBetween(r.firstDate, addDays(r.daysFrom, last)) + 1 : 0;
  if (!r.firstDate)
    return <p className="text-xs text-muted-foreground">Henüz tekrar yok. Sprintte oluşan tekrarlar burada gün gün görünür.</p>;
  return (
    <div className="flex flex-wrap items-end gap-x-6 gap-y-3">
      <DayGrid
        from={r.daysFrom}
        count={r.days.length}
        color={color}
        start={r.firstDate ?? undefined}
        level={(i) => (r.days[i].done ? r.days[i].done / r.days[i].total : 0)}
        miss={(i) => r.days[i].total > 0 && i < last}
        label={(i, date) => {
          const d = r.days[i];
          if (!d.total) return `${shortDate(date)}: tekrar yok`;
          return `${shortDate(date)}: ${d.done === d.total ? "yapıldı" : i === last ? "bekliyor" : "yapılmadı"}`;
        }}
      />
      <Stats>
        <Stat
          label="Seri"
          value={
            <>
              <Flame className="size-3.5" /> {r.streak} tekrar
            </>
          }
          tone={r.streak ? "text-orange-500" : "text-muted-foreground"}
        />
        <Stat label="Başlayalı" value={`${since} gün`} />
        <Stat label="Tamamlanan" value={`${r.allDone} kez`} />
        <Stat label="Yapılmayan" value={`${r.allMissed} kez`} tone={r.allMissed ? "text-red-500/80" : undefined} />
      </Stats>
    </div>
  );
}

export function useRuleColor(ruleId: number): string {
  const { state } = useStore();
  const rule = state.rules.find((x) => x.id === ruleId);
  return state.categories.find((c) => c.id === rule?.categoryId)?.color ?? "#6366f1";
}

export function RecurringCard({ r, className }: { r: Recurring; className?: string }) {
  const color = useRuleColor(r.ruleId);
  const last = r.days.length - 1;
  const today = r.days[last];
  const rate = r.total ? Math.round((r.done / r.total) * 100) : null;
  return (
    <CardShell
      className={className}
      color={color}
      title={r.title}
      badge={
        rate != null ? (
          <span className="shrink-0 rounded-full bg-muted px-1.5 py-0.5 text-[10px] text-muted-foreground" title="Son 4 sprint">
            %{rate} ({r.done}/{r.total})
          </span>
        ) : undefined
      }
      right={
        today?.total ? (
          <TodayMark done={today.done === today.total} title={today.done === today.total ? "Bugün yapıldı" : "Bugün henüz yapılmadı"} />
        ) : undefined
      }
    >
      <RecurringBody r={r} color={color} />
    </CardShell>
  );
}
export function GridLegend({ text }: { text: string }) {
  const sw = "size-2.5 rounded-[2px]";
  return (
    <p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-muted-foreground">
      <span className="flex items-center gap-1">
        <span className={sw} style={{ backgroundColor: mix("var(--muted-foreground)", 85, "var(--muted)") }} /> yapıldı
      </span>
      <span className="flex items-center gap-1">
        <span className={sw} style={{ backgroundColor: mix("var(--muted-foreground)", 22, "var(--muted)") }} /> yapılmadı
      </span>
      <span className="flex items-center gap-1">
        <span className={cn(sw, "bg-muted")} /> boş
      </span>
      <span>{text}</span>
    </p>
  );
}
