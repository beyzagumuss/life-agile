// EXPERIMENT: "Bugün" page (openwiki/today.md). Client only, no server changes (the motivation line is shared with Takvim).
// To remove: delete web/src/components/app/today/ and web/src/pages/bugun.astro, then the "today" lines in
// App.tsx (PAGES), AppShell.tsx (NAV) and lib/strings.ts (PAGE_LABEL), and openwiki/today.md (+ index link).
import type { CalendarEvent, MarkStatus, Task, TaskBlock } from "@shared/types.ts";
import { CalendarClock, CalendarPlus, Check, Clock, Flag, Sun, X } from "lucide-react";
import { useCallback, useEffect, useMemo, useState } from "react";
import { Button } from "@/components/ui/button";
import { api } from "@/lib/api";
import { fmt, longDate, shortDate } from "@/lib/dates";
import { isActiveWork, matchesView, useStore } from "@/lib/store";
import { PRIORITY_LABEL } from "@/lib/strings";
import { cn } from "@/lib/utils";
import { kindMeta } from "../calendar/eventMeta";
import { Assignees, CategoryDot, EmptyState, fmtSp, SpBadge, ViewTabs } from "../common";
import { usePanel } from "../DetailPanel";
import { MotivationBanner } from "../MotivationBanner";
import { useTaskDialog } from "../TaskDialog";

type Item =
  | { key: string; kind: "part"; start: string | null; end: string | null; status: MarkStatus; task: Task; block: TaskBlock }
  | { key: string; kind: "event"; start: string | null; end: string | null; status: MarkStatus; event: CalendarEvent };

const onDay = (b: { date: string; endDate: string | null }, day: string) => b.date <= day && (b.endDate ?? b.date) >= day;

/** Done / missed toggles; a click on the active one sets the item back to planned. */
function Marks({ status, onChange }: { status: MarkStatus; onChange: (s: MarkStatus) => void }) {
  const btn = (s: MarkStatus, active: string, icon: React.ReactNode, label: string) => (
    <button
      type="button"
      onClick={(e) => {
        e.stopPropagation();
        onChange(status === s ? "planned" : s);
      }}
      className={cn("flex size-7 items-center justify-center rounded-md border text-muted-foreground hover:bg-accent", status === s && active)}
      aria-label={label}
      title={label}
    >
      {icon}
    </button>
  );
  return (
    <div className="flex shrink-0 gap-1">
      {btn("done", "border-emerald-600 bg-emerald-600 text-white hover:bg-emerald-600", <Check className="size-4" />, "Yapıldı")}
      {btn("missed", "border-red-500 bg-red-500 text-white hover:bg-red-500", <X className="size-4" />, "Yapılmadı")}
    </div>
  );
}

function timeText(start: string | null, end: string | null): string {
  if (!start) return "Tüm gün";
  return end ? `${start}–${end}` : start;
}

export default function TodayPage() {
  const { state } = useStore();
  const { openTask } = useTaskDialog();
  const panel = usePanel();
  const today = state.today;
  const [events, setEvents] = useState<CalendarEvent[]>([]);
  const v = state.versions;

  const loadEvents = useCallback(() => {
    void api.get<CalendarEvent[]>(`/api/calendar-events?from=${today}&to=${today}`).then(setEvents).catch(() => {});
  }, [today]);
  useEffect(loadEvents, [loadEvents, v["calendarEvent.upsert"], v["calendarEvent.delete"], v["eventRules.changed"]]);

  const tasks = useMemo(
    () => Object.values(state.tasks).filter((t) => !t.cancelledAt && matchesView(t, state.view)),
    [state.tasks, state.view],
  );

  // Today: task parts on this day (also multi-day parts that cover it) and events.
  const items = useMemo<Item[]>(() => {
    const out: Item[] = [];
    for (const t of tasks)
      for (const b of t.blocks)
        if (onDay(b, today)) {
          // A timed multi-day part shows today's hours of it.
          const multi = !!b.endDate && !!b.startTime;
          const start = multi && today !== b.date ? "00:00" : b.startTime;
          const end = multi && today !== b.endDate ? "23:59" : b.endTime;
          out.push({ key: `b${b.id}`, kind: "part", start, end, status: b.status, task: t, block: b });
        }
    for (const e of events) {
      const view = state.view;
      const mine = view === "all" || (view === "shared" ? e.attendeeIds.length > 1 : e.attendeeIds.includes(view));
      if (!mine || !onDay(e, today)) continue;
      // A timed multi-day event shows today's part of it (e.g. Saturday 00:00–23:30).
      const multi = !!e.endDate && !!e.startTime;
      const start = multi && today !== e.date ? "00:00" : e.startTime;
      const end = multi && today !== e.endDate ? "23:59" : e.endTime;
      out.push({ key: `e${e.id}`, kind: "event", start, end, status: e.status, event: e });
    }
    return out.sort((a, b) => (a.start ?? "").localeCompare(b.start ?? "") || a.key.localeCompare(b.key));
  }, [tasks, events, today, state.view]);

  const todayTaskIds = new Set(items.filter((i) => i.kind === "part").map((i) => (i.kind === "part" ? i.task.id : 0)));

  // Work I can take: open tasks of the running week without a part today, most urgent first.
  const candidates = useMemo(
    () =>
      tasks
        .filter(
          (t) =>
            isActiveWork(t, state) &&
            t.status !== "done" &&
            !(t.recurringRuleId && t.missedAt) &&
            !t.blocks.some((b) => onDay(b, today)),
        )
        .sort(
          (a, b) =>
            b.priority - a.priority ||
            (a.dueDate ?? "9999").localeCompare(b.dueDate ?? "9999") ||
            (a.blocks.length ? 1 : 0) - (b.blocks.length ? 1 : 0) ||
            a.id - b.id,
        ),
    [tasks, state.activeSprint, state.plannedSprint, today],
  );
  const dueOrLate = candidates.filter((t) => t.dueDate && t.dueDate <= today);
  const rest = candidates.filter((t) => !(t.dueDate && t.dueDate <= today));

  // Today's SP: each task once.
  const todayTasks = [...todayTaskIds].map((id) => state.tasks[id]).filter((t): t is Task => !!t);
  const plannedSp = todayTasks.reduce((s, t) => s + (t.sp ?? 0), 0);
  const doneSp = todayTasks
    .filter((t) => t.status === "done" || t.blocks.filter((b) => onDay(b, today)).every((b) => b.status === "done"))
    .reduce((s, t) => s + (t.sp ?? 0), 0);
  const doneCount = items.filter((i) => i.status !== "planned").length;

  const markPart = (b: TaskBlock, status: MarkStatus) => void api.patch(`/api/blocks/${b.id}`, { status });
  const markEvent = (e: CalendarEvent, status: MarkStatus) => {
    setEvents((list) => list.map((x) => (x.id === e.id ? { ...x, status } : x)));
    void api.patch(`/api/calendar-events/${e.id}`, { status });
  };

  /** Puts a task on today: moves its single future planned part, else adds an all-day part. */
  const takeToday = async (t: Task) => {
    const only = t.blocks.length === 1 ? t.blocks[0] : null;
    if (only && only.status === "planned" && only.date > today && !only.endDate)
      await api.patch(`/api/blocks/${only.id}`, { date: today, startTime: only.startTime, endTime: only.endTime });
    else await api.post(`/api/tasks/${t.id}/blocks`, { date: today });
  };

  const candidateRow = (t: Task) => {
    const next = t.blocks.filter((b) => b.status === "planned" && b.date > today).sort((a, b) => a.date.localeCompare(b.date))[0];
    const late = t.dueDate && t.dueDate < today;
    return (
      <div
        key={t.id}
        role="button"
        tabIndex={0}
        onClick={() => openTask(t.id)}
        onKeyDown={(e) => e.key === "Enter" && openTask(t.id)}
        className={cn(
          "flex cursor-pointer items-center gap-2 rounded-lg border bg-card px-2.5 py-2 hover:bg-accent/40",
          panel.current?.kind === "task" && panel.current.id === t.id && "ring-2 ring-primary/60",
        )}
      >
        <CategoryDot category={state.categories.find((c) => c.id === t.categoryId)} />
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm">{t.title}</p>
          <p className="flex flex-wrap items-center gap-x-2 text-[11px] text-muted-foreground">
            {t.priority >= 2 && (
              <span className={cn("flex items-center gap-0.5", t.priority === 3 ? "text-red-500" : "text-amber-500")}>
                <Flag className="size-3" /> {PRIORITY_LABEL[t.priority]}
              </span>
            )}
            {t.dueDate && <span className={cn(late && "font-medium text-red-500")}>Son: {shortDate(t.dueDate)}</span>}
            {next && (
              <span className="flex items-center gap-0.5">
                <CalendarClock className="size-3" /> {fmt(next.date, "EEE")} planlı
              </span>
            )}
            {!next && t.blocks.length === 0 && <span>takvimde yok</span>}
          </p>
        </div>
        <SpBadge sp={t.sp} />
        <Assignees ids={t.assigneeIds} className="hidden sm:flex" />
        <Button
          size="sm"
          variant="outline"
          className="h-7 shrink-0 px-2"
          aria-label="Bugüne al"
          onClick={(e) => {
            e.stopPropagation();
            void takeToday(t);
          }}
          title={next ? "Planlı günü bugüne taşı" : "Bugüne tüm gün olarak ekle"}
        >
          <CalendarPlus className="size-3.5" /> <span className="hidden sm:inline">Bugüne al</span>
        </Button>
      </div>
    );
  };

  return (
    <div className="mx-auto max-w-6xl space-y-4">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <h2 className="flex items-center gap-2 text-lg font-semibold">
          <Sun className="size-5 text-amber-500" /> {longDate(today)}
        </h2>
        <span className="text-sm text-muted-foreground">
          {items.length} iş · {doneCount} işaretli{plannedSp > 0 && ` · ${fmtSp(doneSp)}/${fmtSp(plannedSp)} SP`}
        </span>
        <ViewTabs className="ml-auto" />
      </div>

      <MotivationBanner />

      <div className="grid grid-cols-[minmax(0,1fr)] gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,24rem)]">
        <section className="space-y-2">
          <h3 className="text-sm font-medium">Bugün</h3>
          <p className="text-xs text-muted-foreground">Bugüne yerleştirilmiş görev parçaları ve etkinlikler. ✓ yapıldı, ✕ yapılmadı.</p>
          {items.length === 0 ? (
            <EmptyState title="Bugün için plan yok.">
              <p className="text-xs text-muted-foreground">Sağdaki listeden "Bugüne al" ile görev ekleyin.</p>
            </EmptyState>
          ) : (
            <div className="space-y-1.5">
              {items.map((it) => {
                const isPart = it.kind === "part";
                const title = isPart ? it.task.title : it.event.title;
                const meta = !isPart ? kindMeta(it.event.kind) : null;
                const Icon = meta?.icon;
                const parts = isPart && it.task.blocks.length > 1 ? `${it.task.blocks.findIndex((b) => b.id === it.block.id) + 1}/${it.task.blocks.length}` : null;
                return (
                  <div
                    key={it.key}
                    role="button"
                    tabIndex={0}
                    onClick={() => (isPart ? openTask(it.task.id, { blockId: it.block.id }) : panel.open({ kind: "event", draft: { ...it.event } }))}
                    className={cn(
                      "flex cursor-pointer items-center gap-2 rounded-lg border bg-card px-2.5 py-2 hover:bg-accent/40 sm:gap-3 sm:px-3",
                      it.status !== "planned" && "opacity-60",
                    )}
                  >
                    <span className="flex w-12 shrink-0 items-center gap-1 text-[11px] leading-tight text-muted-foreground tabular-nums sm:w-20 sm:text-xs">
                      <Clock className="hidden size-3 sm:block" /> {timeText(it.start, it.end)}
                    </span>
                    <div className="min-w-0 flex-1">
                      <p className={cn("flex items-center gap-1.5 truncate text-sm", it.status === "missed" && "line-through")}>
                        {Icon && <Icon className="size-3.5 shrink-0" style={{ color: meta!.color }} />}
                        {isPart && <CategoryDot category={state.categories.find((c) => c.id === it.task.categoryId)} />}
                        <span className="truncate">{title}</span>
                        {parts && <span className="shrink-0 text-xs text-muted-foreground">{parts}</span>}
                      </p>
                      {isPart && it.block.endDate && (
                        <p className="text-[11px] text-muted-foreground">
                          {shortDate(it.block.date)} – {shortDate(it.block.endDate)}
                        </p>
                      )}
                    </div>
                    {isPart && <SpBadge sp={it.task.sp} />}
                    <Assignees ids={isPart ? it.task.assigneeIds : it.event.attendeeIds} className="hidden sm:flex" />
                    <Marks status={it.status} onChange={(s) => (isPart ? markPart(it.block, s) : markEvent(it.event, s))} />
                  </div>
                );
              })}
            </div>
          )}
        </section>

        <section className="space-y-2">
          <h3 className="text-sm font-medium">Alabileceğin görevler</h3>
          <p className="text-xs text-muted-foreground">Bu haftanın açık işleri; bugüne konmamış olanlar. Önce öncelik ve son tarih.</p>
          {candidates.length === 0 ? (
            <EmptyState title="Açık görev yok." />
          ) : (
            <div className="space-y-3">
              {dueOrLate.length > 0 && (
                <div className="space-y-1.5">
                  <p className="text-xs font-medium text-red-500">Son tarihi bugün veya geçmiş ({dueOrLate.length})</p>
                  {dueOrLate.map(candidateRow)}
                </div>
              )}
              {rest.length > 0 && (
                <div className="space-y-1.5">
                  {dueOrLate.length > 0 && <p className="text-xs font-medium text-muted-foreground">Diğerleri ({rest.length})</p>}
                  {rest.map(candidateRow)}
                </div>
              )}
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
