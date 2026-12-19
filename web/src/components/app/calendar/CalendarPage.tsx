// Week calendar, 24 hours. Uses shared CalendarGrid (same component as Bugün's Zaman view). See openwiki/calendar.md.
import type { CalendarEvent, MarkStatus, Task } from "@shared/types.ts";
import { AlertCircle, CalendarClock, ChevronLeft, ChevronRight, Flag, GripVertical, PanelRight, Plus } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { api } from "@/lib/api";
import { addDays, fmt, shortDate, weekDates, weekStart } from "@/lib/dates";
import { useHolidays } from "@/lib/holidays";
import { useCalendarItems } from "@/lib/items";
import { isActiveWork, matchesView, useStore, type ViewFilter } from "@/lib/store";
import { PRIORITY_LABEL } from "@/lib/strings";
import { cn } from "@/lib/utils";
import { projectTimedSpan } from "@/lib/visualDay";
import { Assignees, CategoryDot, PageToolbar, SpBadge, ViewTabs } from "../common";
import { usePanel } from "../DetailPanel";
import { MotivationBanner } from "../MotivationBanner";
import { compareTasks } from "../TaskCard";
import { useTaskDialog } from "../TaskDialog";
import { SlotPanel, UnmarkedPanel, type Slot, type UnmarkedItem } from "./CalendarDialogs";
import { CalendarGrid, type GridItem, type MovePatch } from "./CalendarGrid";
import { isUnmarked, nowMinutes } from "./eventMeta";

type Panel = { type: "slot"; slot: Slot } | { type: "unmarked" };

function useIsMobile(): boolean {
  const [m, setM] = useState(() => window.matchMedia("(max-width: 767px)").matches);
  useEffect(() => {
    const q = window.matchMedia("(max-width: 767px)");
    const on = () => setM(q.matches);
    q.addEventListener("change", on);
    return () => q.removeEventListener("change", on);
  }, []);
  return m;
}

function eventMatchesView(e: CalendarEvent, view: ViewFilter): boolean {
  if (view === "all") return true;
  if (view === "shared") return e.attendeeIds.length > 1;
  return e.attendeeIds.includes(view);
}

export default function CalendarPage() {
  const { state, dispatch } = useStore();
  const { openTask, openNew } = useTaskDialog();
  const detail = usePanel();
  const mobile = useIsMobile();
  const baseWeek = state.activeSprint?.startDate ?? weekStart(state.today);
  const [week, setWeek] = useState(baseWeek);
  const [panel, setPanel] = useState<Panel | null>(null);
  const [fetchedTasks, setFetchedTasks] = useState<Task[]>([]);
  const [nowMin, setNowMin] = useState(nowMinutes);

  const dates = weekDates(week);
  // Fetch through next Monday so Sunday's 00:00–03:00 spillover appears at the bottom of Sunday's column.
  const fetchTo = addDays(dates[6], 1);
  const { events, setEvents, habitLogs, setHabitLogs } = useCalendarItems(dates[0], fetchTo);
  const holidays = useHolidays(dates[0], dates[6]);

  const [sidePanel, setSidePanel] = useState(() => {
    try {
      const saved = localStorage.getItem("la.calendarPanel");
      if (saved) return saved === "1";
    } catch {}
    return window.matchMedia("(min-width: 1280px)").matches;
  });
  const toggleSidePanel = () =>
    setSidePanel((open) => {
      try {
        localStorage.setItem("la.calendarPanel", open ? "0" : "1");
      } catch {}
      return !open;
    });

  const step = (dir: 1 | -1) => setWeek(addDays(week, 7 * dir));
  const goNow = () => setWeek(baseWeek);
  const v = state.versions;

  useEffect(() => {
    const t = setInterval(() => setNowMin(nowMinutes()), 60_000);
    return () => clearInterval(t);
  }, []);

  useEffect(() => {
    void api.get<Task[]>(`/api/calendar?from=${dates[0]}&to=${fetchTo}`).then(setFetchedTasks);
  }, [week, v["task.delete"], v["sprint.changed"]]);

  const tasksById = useMemo(() => {
    const m = new Map<number, Task>();
    for (const t of fetchedTasks) m.set(t.id, t);
    for (const t of Object.values(state.tasks)) m.set(t.id, t);
    return m;
  }, [fetchedTasks, state.tasks]);

  const items = useMemo<GridItem[]>(() => {
    const out: GridItem[] = [];
    for (const t of tasksById.values()) {
      if (!matchesView(t, state.view) || t.cancelledAt) continue;
      for (const b of t.blocks) {
        if (b.date > fetchTo || (b.endDate ?? b.date) < dates[0]) continue;
        if (b.startTime) {
          for (const s of projectTimedSpan({ date: b.date, endDate: b.endDate, startTime: b.startTime, endTime: b.endTime }, dates, 60)) {
            out.push({
              key: s.clipped ? `b${b.id}@${s.visualDate}` : `b${b.id}`,
              kind: "block",
              date: s.visualDate,
              endDate: null,
              startTime: b.startTime,
              endTime: b.endTime,
              startMin: s.startMin,
              endMin: s.endMin,
              status: b.status,
              block: b,
              task: t,
              segment: s.clipped,
            });
          }
          continue;
        }
        if (b.date > dates[6] || (b.endDate ?? b.date) < dates[0]) continue;
        out.push({ key: `b${b.id}`, kind: "block", date: b.date, endDate: b.endDate, startTime: null, endTime: null, status: b.status, block: b, task: t });
      }
    }
    for (const e of events) {
      if (!eventMatchesView(e, state.view)) continue;
      if (e.startTime) {
        for (const s of projectTimedSpan({ date: e.date, endDate: e.endDate, startTime: e.startTime, endTime: e.endTime }, dates, 60)) {
          out.push({
            key: s.clipped ? `e${e.id}@${s.visualDate}` : `e${e.id}`,
            kind: "event",
            date: s.visualDate,
            endDate: null,
            startTime: e.startTime,
            endTime: e.endTime,
            startMin: s.startMin,
            endMin: s.endMin,
            status: e.status,
            event: e,
            segment: s.clipped,
          });
        }
        continue;
      }
      if (e.date > dates[6] || (e.endDate ?? e.date) < dates[0]) continue;
      out.push({ key: `e${e.id}`, kind: "event", date: e.date, endDate: e.endDate, startTime: null, endTime: null, status: e.status, event: e });
    }
    const habits = new Map(state.habits.map((h) => [h.id, h]));
    for (const l of habitLogs) {
      const habit = habits.get(l.habitId);
      if (!habit || (typeof state.view === "number" ? l.userId !== state.view : state.view === "shared")) continue;
      const status = habit.kind === "good" ? l.status : "planned";
      if (l.startTime) {
        for (const s of projectTimedSpan({ date: l.date, endDate: l.endDate, startTime: l.startTime, endTime: l.endTime }, dates, 60)) {
          out.push({
            key: s.clipped ? `h${l.id}@${s.visualDate}` : `h${l.id}`,
            kind: "habit",
            date: s.visualDate,
            endDate: null,
            startTime: l.startTime,
            endTime: l.endTime,
            startMin: s.startMin,
            endMin: s.endMin,
            status,
            log: l,
            habit,
            segment: s.clipped,
          });
        }
        continue;
      }
      if (l.date < dates[0] || l.date > dates[6]) continue;
      out.push({ key: `h${l.id}`, kind: "habit", date: l.date, endDate: l.endDate, startTime: null, endTime: null, status, log: l, habit });
    }
    return out;
  }, [tasksById, events, habitLogs, state.habits, state.view, week]);

  const unmarked = useMemo(
    () =>
      items.filter((i) => {
        if (i.kind === "habit")
          return (
            i.habit.kind === "good" &&
            (!i.segment || items.find((x) => x.kind === "habit" && x.log.id === i.log.id) === i) &&
            isUnmarked(i.log, state.today, nowMin)
          );
        if (i.kind === "event")
          return (!i.segment || items.find((x) => x.kind === "event" && x.event.id === i.event.id) === i) && isUnmarked(i.event, state.today, nowMin);
        return (!i.segment || items.find((x) => x.kind === "block" && x.block.id === i.block.id) === i) && isUnmarked(i.block, state.today, nowMin);
      }),
    [items, state.today, nowMin],
  );
  const unmarkedKeys = useMemo(() => new Set(unmarked.map((i) => i.key)), [unmarked]);

  const sprintFor = (date: string): number | null => {
    for (const s of [state.activeSprint, state.plannedSprint]) if (s && date >= s.startDate && date <= s.endDate) return s.id;
    return null;
  };
  const weekSprint = sprintFor(dates[0]);
  const sideTasks = Object.values(state.tasks)
    .filter(
      (t) =>
        (weekSprint === state.activeSprint?.id ? isActiveWork(t, state) : t.sprintId !== null && t.sprintId === weekSprint) &&
        t.status !== "done" &&
        !t.cancelledAt &&
        !(t.recurringRuleId && t.missedAt) &&
        (!t.recurringRuleId || t.blocks.length === 0) &&
        matchesView(t, state.view),
    )
    .sort(compareTasks);

  const openItem = (it: GridItem) => {
    if (it.kind === "block") openTask(it.task.id, { blockId: it.block.id });
    else if (it.kind === "habit") detail.open({ kind: "habit", draft: { ...it.log } });
    else if (it.event.ordinary) detail.open({ kind: "ordinary", draft: { ...it.event } });
    else detail.open({ kind: "event", draft: { ...it.event } });
  };

  const moveLocal = (it: GridItem, patch: MovePatch) => {
    if (it.kind === "block") {
      const t = tasksById.get(it.task.id);
      if (!t) return;
      const blocks = t.blocks.map((b) => (b.id === it.block.id ? { ...b, ...patch, endDate: patch.endDate ?? null } : b));
      if (state.tasks[t.id]) dispatch({ type: "task", task: { ...t, blocks } });
      else setFetchedTasks((list) => list.map((x) => (x.id === t.id ? { ...x, blocks } : x)));
      void api.patch(`/api/blocks/${it.block.id}`, patch);
    } else if (it.kind === "habit") {
      const habitPatch = { date: patch.date, endDate: patch.endDate ?? null, startTime: patch.startTime, endTime: patch.endTime };
      setHabitLogs((list) => list.map((l) => (l.id === it.log.id ? { ...l, ...habitPatch } : l)));
      void api.patch(`/api/habit-logs/${it.log.id}`, habitPatch);
    } else {
      setEvents((list) => list.map((e) => (e.id === it.event.id ? { ...e, ...patch, endDate: patch.endDate ?? null } : e)));
      void api.patch(`/api/calendar-events/${it.event.id}`, patch);
    }
  };

  const markLocal = (it: GridItem, status: MarkStatus) => {
    if (it.kind === "block") {
      const t = tasksById.get(it.task.id);
      if (t) {
        const blocks = t.blocks.map((b) => (b.id === it.block.id ? { ...b, status } : b));
        if (state.tasks[t.id]) dispatch({ type: "task", task: { ...t, blocks } });
        else setFetchedTasks((list) => list.map((x) => (x.id === t.id ? { ...x, blocks } : x)));
      }
      void api.patch(`/api/blocks/${it.block.id}`, { status });
    } else if (it.kind === "habit") {
      setHabitLogs((list) => list.map((l) => (l.id === it.log.id ? { ...l, status } : l)));
      void api.patch(`/api/habit-logs/${it.log.id}`, { status });
    } else {
      setEvents((list) => list.map((e) => (e.id === it.event.id ? { ...e, status } : e)));
      void api.patch(`/api/calendar-events/${it.event.id}`, { status });
    }
  };

  const handleDropExternal = (kind: "task" | "habit", id: number, target: { date: string; endDate?: string | null; startTime: string | null; endTime: string | null }) => {
    if (kind === "task") {
      void api.post(`/api/tasks/${id}/blocks`, target);
    } else {
      void api.post("/api/habit-logs", { habitId: id, ...target, status: "planned" });
    }
  };

  const weekLabelText = `${fmt(dates[0], "d MMM")} – ${fmt(dates[6], "d MMM yyyy")}`;
  const closePanel = () => setPanel(null);

  return (
    <div className="flex h-[calc(100dvh-10rem)] flex-col gap-3 md:h-[calc(100dvh-6rem-1px)]">
      <MotivationBanner className="shrink-0" />
      <PageToolbar
        left={
          <>
            <div className="flex items-center gap-1">
              <Button variant="outline" size="icon" className="size-8" onClick={() => step(-1)} aria-label="Önceki hafta">
                <ChevronLeft className="size-4" />
              </Button>
              <Button variant="outline" size="sm" className="h-8" onClick={goNow}>
                Bu hafta
              </Button>
              <Button variant="outline" size="icon" className="size-8" onClick={() => step(1)} aria-label="Sonraki hafta">
                <ChevronRight className="size-4" />
              </Button>
            </div>
            <span className="text-sm font-medium">{weekLabelText}</span>
            {unmarked.length > 0 && (
              <Button variant="outline" size="sm" className="h-8 border-amber-500/60 text-amber-700 dark:text-amber-400" onClick={() => setPanel({ type: "unmarked" })}>
                <AlertCircle className="size-4" /> İşaretlenmemiş ({unmarked.length})
              </Button>
            )}
          </>
        }
        right={
          <>
            <ViewTabs />
            <Button
              variant="outline"
              size="sm"
              className="h-8"
              onClick={() => setPanel({ type: "slot", slot: { date: dates.includes(state.today) ? state.today : dates[0], startTime: null, endTime: null } })}
            >
              <Plus className="size-4" /> Ekle
            </Button>
            {!mobile && (
              <Button
                variant={sidePanel ? "secondary" : "outline"}
                size="icon"
                className="hidden size-8 lg:inline-flex"
                onClick={() => toggleSidePanel()}
                aria-pressed={sidePanel}
                title={sidePanel ? "Haftanın görevlerini gizle" : "Haftanın görevlerini göster"}
              >
                <PanelRight className="size-4" />
              </Button>
            )}
          </>
        }
      />

      <div className="flex min-h-0 flex-1 gap-3">
        <CalendarGrid
          dates={dates}
          items={items}
          unmarkedKeys={unmarkedKeys}
          holidays={holidays}
          nowMin={nowMin}
          mobile={mobile}
          onOpenItem={openItem}
          onMoveItem={moveLocal}
          onMarkItem={markLocal}
          onCreateSlot={(slot) => setPanel({ type: "slot", slot })}
          onDropExternal={handleDropExternal}
        />

        {!mobile &&
          sidePanel &&
          !detail.current &&
          (() => {
            const dueOrLate = sideTasks.filter((t) => t.dueDate && t.dueDate <= state.today);
            const rest = sideTasks.filter((t) => !(t.dueDate && t.dueDate <= state.today));
            const renderSideTask = (t: Task) => {
              const next = t.blocks.filter((b) => b.status === "planned" && b.date >= state.today).sort((a, b) => a.date.localeCompare(b.date))[0];
              const late = !!t.dueDate && t.dueDate < state.today;
              return (
                <div
                  key={t.id}
                  draggable
                  role="button"
                  tabIndex={0}
                  onDragStart={(e) => e.dataTransfer.setData("text/task-id", String(t.id))}
                  onClick={() => openTask(t.id)}
                  onKeyDown={(e) => e.key === "Enter" && openTask(t.id)}
                  className="flex cursor-grab items-center gap-2 rounded-lg border bg-card px-2.5 py-2 hover:bg-accent/40 active:cursor-grabbing"
                >
                  <GripVertical className="-ml-1 size-3.5 shrink-0 text-muted-foreground/60" aria-hidden />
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
                      {next ? (
                        <span className="flex items-center gap-0.5">
                          <CalendarClock className="size-3" /> {fmt(next.date, "EEE")} planlı
                        </span>
                      ) : t.blocks.length > 0 ? (
                        <span>{t.blocks.length} parça</span>
                      ) : (
                        <span>takvimde yok</span>
                      )}
                      {t.progress > 0 && <span className="tabular-nums">%{t.progress}</span>}
                    </p>
                  </div>
                  <SpBadge sp={t.sp} />
                  <Assignees ids={t.assigneeIds} />
                </div>
              );
            };
            return (
              <aside className="hidden min-h-0 w-72 shrink-0 flex-col gap-2 lg:flex">
                <h3 className="text-sm font-medium">Haftanın görevleri</h3>
                {sideTasks.length === 0 && <p className="text-xs text-muted-foreground">Açık görev yok.</p>}
                <div className="thin-scroll min-h-0 flex-1 space-y-3 overflow-y-auto pr-1">
                  {dueOrLate.length > 0 && (
                    <div className="space-y-1.5">
                      <p className="text-xs font-medium text-red-500">Son tarihi bugün veya geçmiş ({dueOrLate.length})</p>
                      {dueOrLate.map(renderSideTask)}
                    </div>
                  )}
                  {rest.length > 0 && (
                    <div className="space-y-1.5">
                      {dueOrLate.length > 0 && <p className="text-xs font-medium text-muted-foreground">Diğerleri ({rest.length})</p>}
                      {rest.map(renderSideTask)}
                    </div>
                  )}
                </div>
              </aside>
            );
          })()}
      </div>

      <Dialog open={!!panel} onOpenChange={(o) => !o && closePanel()}>
        <DialogContent className="thin-scroll max-h-[92dvh] gap-0 overflow-y-auto p-0 sm:max-w-md" onOpenAutoFocus={(e) => e.preventDefault()}>
          {panel?.type === "slot" && (
            <SlotPanel
              slot={panel.slot}
              onClose={closePanel}
              onNewTask={() => {
                const s = panel.slot;
                closePanel();
                openNew({ date: s.date, endDate: s.endDate ?? null, startTime: s.startTime, endTime: s.endTime, sprintId: sprintFor(s.date) });
              }}
              onNewEvent={() => {
                const s = panel.slot;
                closePanel();
                detail.open({ kind: "event", draft: { ...s } });
              }}
              onNewOrdinary={() => {
                const s = panel.slot;
                closePanel();
                detail.open({ kind: "ordinary", draft: { ...s } });
              }}
              onNewHabit={(kind) => {
                const s = panel.slot;
                closePanel();
                detail.open({ kind: "habit", draft: { kind, date: s.date, endDate: s.endDate ?? null, startTime: s.startTime, endTime: s.endTime } });
              }}
            />
          )}
          {panel?.type === "unmarked" && (
            <UnmarkedPanel
              items={
                unmarked.map((i) => ({
                  ...i,
                  date: i.kind === "block" ? i.block.date : i.kind === "event" ? i.event.date : i.log.date,
                })) as UnmarkedItem[]
              }
              onChanged={() => setNowMin(nowMinutes())}
            />
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}
