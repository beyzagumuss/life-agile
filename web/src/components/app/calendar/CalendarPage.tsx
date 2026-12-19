// Week calendar, 24 hours. Uses shared CalendarGrid, SideTaskList, SlotDialog, and UnmarkedDialog. See openwiki/calendar.md.
import type { CalendarEvent, MarkStatus, Task } from "@shared/types.ts";
import { AlertCircle, ChevronLeft, ChevronRight, PanelRight, Plus } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { Button } from "@/components/ui/button";
import { api } from "@/lib/api";
import { addDays, fmt, weekDates, weekStart } from "@/lib/dates";
import { useHolidays } from "@/lib/holidays";
import { useCalendarItems } from "@/lib/items";
import { isActiveWork, matchesView, useStore, type ViewFilter } from "@/lib/store";
import { projectTimedSpan } from "@/lib/visualDay";
import { PageToolbar, ViewTabs } from "../common";
import { useMedia, usePanel } from "../DetailPanel";
import { MotivationBanner } from "../MotivationBanner";
import { compareTasks } from "../TaskCard";
import { SlotDialog, UnmarkedDialog, type Slot } from "./CalendarDialogs";
import { CalendarGrid, type GridItem, type MovePatch } from "./CalendarGrid";
import { SideTaskList } from "./SideTaskList";
import { computeUnmarked, useNowMinute, useOpenGridItem } from "./useCalendarPage";

function eventMatchesView(e: CalendarEvent, view: ViewFilter): boolean {
  if (view === "all") return true;
  if (view === "shared") return e.attendeeIds.length > 1;
  return e.attendeeIds.includes(view);
}

export default function CalendarPage() {
  const { state, dispatch } = useStore();
  const detail = usePanel();
  const mobile = useMedia("(max-width: 767px)");
  const baseWeek = state.activeSprint?.startDate ?? weekStart(state.today);
  const [week, setWeek] = useState(baseWeek);
  const [slot, setSlot] = useState<Slot | null>(null);
  const [showUnmarked, setShowUnmarked] = useState(false);
  const [fetchedTasks, setFetchedTasks] = useState<Task[]>([]);
  const nowMin = useNowMinute();
  const openItem = useOpenGridItem();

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
    void api.get<Task[]>(`/api/calendar?from=${dates[0]}&to=${fetchTo}`).then(setFetchedTasks);
  }, [week, state.activeGroupId, v["task.delete"], v["sprint.changed"]]);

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

  const unmarked = useMemo(() => computeUnmarked(items, state.today, nowMin), [items, state.today, nowMin]);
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
    if (kind === "task") void api.post(`/api/tasks/${id}/blocks`, target);
    else void api.post("/api/habit-logs", { habitId: id, ...target, status: "planned" });
  };

  const weekLabelText = `${fmt(dates[0], "d MMM")} – ${fmt(dates[6], "d MMM yyyy")}`;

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
              <Button variant="outline" size="sm" className="h-8 border-amber-500/60 text-amber-700 dark:text-amber-400" onClick={() => setShowUnmarked(true)}>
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
              onClick={() => setSlot({ date: dates.includes(state.today) ? state.today : dates[0], startTime: null, endTime: null })}
            >
              <Plus className="size-4" /> Ekle
            </Button>
            {!mobile && (
              <Button
                variant={sidePanel ? "secondary" : "outline"}
                size="icon"
                className="hidden size-8 lg:inline-flex"
                onClick={toggleSidePanel}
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
          onCreateSlot={setSlot}
          onDropExternal={handleDropExternal}
        />

        {!mobile && sidePanel && !detail.current && (
          <aside className="hidden min-h-0 w-72 shrink-0 flex-col gap-2 lg:flex">
            <h3 className="text-sm font-medium">Haftanın görevleri</h3>
            {sideTasks.length === 0 ? (
              <p className="text-xs text-muted-foreground">Açık görev yok.</p>
            ) : (
              <div className="thin-scroll min-h-0 flex-1 overflow-y-auto pr-1">
                <SideTaskList tasks={sideTasks} today={state.today} showProgress />
              </div>
            )}
          </aside>
        )}
      </div>

      <SlotDialog slot={slot} sprintId={slot ? sprintFor(slot.date) : null} onClose={() => setSlot(null)} />
      <UnmarkedDialog open={showUnmarked} items={unmarked} onClose={() => setShowUnmarked(false)} />
    </div>
  );
}
