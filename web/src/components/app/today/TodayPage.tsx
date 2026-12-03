// "Bugün" page (openwiki/today.md): list or time view of today. Client only (the motivation line is shared with Takvim).
import {
  DndContext,
  DragOverlay,
  MouseSensor,
  TouchSensor,
  useDraggable,
  useDroppable,
  useSensor,
  useSensors,
  type DragEndEvent,
  type DragMoveEvent,
  type DragStartEvent,
} from "@dnd-kit/core";
import type { CalendarEvent, MarkStatus, Task, TaskBlock } from "@shared/types.ts";
import { CalendarClock, CalendarPlus, Check, Clock, Flag, GripVertical, List, Sun, X } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState, type HTMLAttributes, type RefObject } from "react";
import { Button } from "@/components/ui/button";
import { api } from "@/lib/api";
import { fmt, longDate, minutesToTime, shortDate } from "@/lib/dates";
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

type Mode = "list" | "time";
const MODE_KEY = "la.todayMode";

/** Time view (default) or list view; remembered on this device. */
function useMode(): [Mode, (m: Mode) => void] {
  const [mode, setMode] = useState<Mode>(() => {
    try {
      return localStorage.getItem(MODE_KEY) === "list" ? "list" : "time";
    } catch {
      return "time";
    }
  });
  const set = (m: Mode) => {
    try {
      localStorage.setItem(MODE_KEY, m);
    } catch {}
    setMode(m);
  };
  return [mode, set];
}

function ModeTabs({ mode, onChange }: { mode: Mode; onChange: (m: Mode) => void }) {
  const item = (m: Mode, icon: React.ReactNode, label: string) => (
    <button
      type="button"
      role="tab"
      aria-selected={mode === m}
      onClick={() => onChange(m)}
      className={cn(
        "flex h-7 items-center gap-1.5 rounded-md px-2.5 text-sm transition-colors",
        mode === m ? "bg-background font-medium shadow-sm" : "text-muted-foreground hover:text-foreground",
      )}
    >
      {icon} {label}
    </button>
  );
  return (
    <div className="inline-flex items-center gap-0.5 rounded-lg bg-muted p-0.5" role="tablist" aria-label="Görünüm">
      {item("list", <List className="size-3.5" />, "Liste")}
      {item("time", <Clock className="size-3.5" />, "Zaman")}
    </div>
  );
}

/**
 * A box that can be dragged in the time view (dnd-kit: mouse after 4 px, touch after a 250 ms press).
 * Ids: "part:<blockId>" (a part of today) or "task:<taskId>" (a task to take).
 */
function DragBox({ id, disabled, className, ...rest }: { id: string; disabled?: boolean } & HTMLAttributes<HTMLDivElement>) {
  const { setNodeRef, attributes, listeners, isDragging } = useDraggable({ id, disabled });
  return (
    <div
      ref={setNodeRef}
      {...rest}
      {...(disabled ? {} : { ...attributes, ...listeners })}
      className={cn(className, !disabled && "touch-manipulation [-webkit-touch-callout:none]", isDragging && "opacity-30")}
    />
  );
}

/** Drag state of the time view: what is dragged and where it would land ("10:15", "Tüm gün"). */
interface DragInfo {
  id: string;
  title: string;
  at: string | null;
}

const SNAP = 15;
const HOUR_PX = 56;
const LONG_MIN = 8 * 60; // 8 hours or more: a background band, like the calendar
const toMin = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5));
const nowMin = () => {
  const d = new Date();
  return d.getHours() * 60 + d.getMinutes();
};

/** Timed items in lanes: overlapping items share the width of their group. */
function layout(list: { it: Item; s: number; e: number }[]) {
  const out: { it: Item; s: number; e: number; lane: number; lanes: number }[] = [];
  let group: typeof out = [];
  let groupEnd = -1;
  const flush = () => {
    const lanes = Math.max(1, ...group.map((g) => g.lane + 1));
    for (const g of group) out.push({ ...g, lanes });
    group = [];
  };
  for (const x of [...list].sort((a, b) => a.s - b.s || b.e - a.e)) {
    if (x.s >= groupEnd && group.length) flush();
    const used = new Set(group.filter((g) => g.e > x.s).map((g) => g.lane));
    let lane = 0;
    while (used.has(lane)) lane++;
    group.push({ ...x, lane, lanes: 1 });
    groupEnd = Math.max(groupEnd, x.e);
  }
  if (group.length) flush();
  return out;
}

/** Time view of today: all-day items on top, then an hour grid with the timed items and a "now" line. */
function TimeView({
  items,
  today,
  row,
  open,
  mark,
  gridRef,
  fromRef,
  drag,
}: {
  items: Item[];
  today: string;
  row: (it: Item) => React.ReactNode;
  open: (it: Item) => void;
  mark: (it: Item, s: MarkStatus) => void;
  /** The hour grid and its first hour, so a drop can be turned into a time. */
  gridRef: RefObject<HTMLDivElement | null>;
  fromRef: RefObject<number>;
  drag: DragInfo | null;
}) {
  const grid = useDroppable({ id: "grid" });
  const allDayZone = useDroppable({ id: "allday" });
  const { state } = useStore();
  const [now, setNow] = useState(nowMin);
  useEffect(() => {
    const t = setInterval(() => setNow(nowMin()), 60_000);
    return () => clearInterval(t);
  }, []);
  const isToday = state.today === today;

  const allDay = items.filter((i) => !i.start);
  const timed = items
    .filter((i) => i.start)
    .map((it) => {
      const s = toMin(it.start!);
      const e = it.end && toMin(it.end) > s ? toMin(it.end) : s + 30;
      return { it, s, e };
    });
  const bands = timed.filter((x) => x.e - x.s >= LONG_MIN);
  const placed = layout(timed.filter((x) => x.e - x.s < LONG_MIN));

  // Hours shown: 07–23 at least, wider when an item is outside.
  const fromH = Math.min(7, ...timed.map((x) => Math.floor(x.s / 60)), ...(isToday ? [Math.floor(now / 60)] : []));
  const toH = Math.max(23, ...timed.map((x) => Math.ceil(x.e / 60)), ...(isToday ? [Math.ceil((now + 1) / 60)] : []));
  const end = Math.min(24, toH);
  const top = (m: number) => ((m - fromH * 60) / 60) * HOUR_PX;
  fromRef.current = fromH;

  return (
    <div className="space-y-2">
      {(allDay.length > 0 || drag) && (
        <div
          ref={allDayZone.setNodeRef}
          className={cn("space-y-1.5 rounded-lg", drag && "min-h-12 border border-dashed p-1.5", allDayZone.isOver && "border-primary bg-primary/5")}
        >
          <p className="text-xs font-medium text-muted-foreground">Tüm gün{drag && " · saatsiz yapmak için buraya bırak"}</p>
          {allDay.map(row)}
        </div>
      )}
      <div
        ref={(el) => {
          grid.setNodeRef(el);
          gridRef.current = el;
        }}
        className={cn("relative rounded-lg border bg-card", grid.isOver && "border-primary")}
        style={{ height: (end - fromH) * HOUR_PX }}
      >
        {Array.from({ length: end - fromH }, (_, i) => (
          <div key={i} className="absolute inset-x-0 border-t border-border/60 first:border-t-0" style={{ top: i * HOUR_PX }}>
            <span className="absolute top-0.5 left-1.5 text-[10px] text-muted-foreground tabular-nums">{String(fromH + i).padStart(2, "0")}:00</span>
          </div>
        ))}
        <div className="absolute inset-y-0 right-1 left-12">
          {bands.map(({ it, s, e }) => {
            const title = it.kind === "part" ? it.task.title : it.event.title;
            return (
              <button
                key={it.key}
                type="button"
                onClick={() => open(it)}
                className={cn("absolute inset-x-0 flex items-start rounded-md border border-dashed bg-muted/40 px-2 py-1 text-left text-[11px] text-muted-foreground hover:bg-muted/70", it.status !== "planned" && "opacity-60")}
                style={{ top: top(s), height: top(e) - top(s) }}
                title={`${title} · ${timeText(it.start, it.end)}`}
              >
                <span className="font-medium text-foreground">{title}</span> · {timeText(it.start, it.end)}
              </button>
            );
          })}
          {placed.map(({ it, s, e, lane, lanes }) => {
            const isPart = it.kind === "part";
            const title = isPart ? it.task.title : it.event.title;
            const meta = !isPart ? kindMeta(it.event.kind) : null;
            const color = isPart ? (state.categories.find((c) => c.id === it.task.categoryId)?.color ?? "#64748b") : meta!.color;
            const h = Math.max(22, top(e) - top(s) - 2);
            return (
              <DragBox
                key={it.key}
                id={isPart ? `part:${it.block.id}` : `event:${it.event.id}`}
                disabled={!isPart || !!it.block.endDate}
                role="button"
                tabIndex={0}
                onClick={() => open(it)}
                onKeyDown={(ev) => ev.key === "Enter" && open(it)}
                className={cn(
                  "absolute flex cursor-pointer gap-1.5 overflow-hidden rounded-md border-l-[3px] px-1.5 py-0.5 text-xs shadow-sm",
                  h < 40 ? "items-center" : "items-start",
                  it.status !== "planned" && "opacity-60",
                )}
                style={{
                  top: top(s) + 1,
                  height: h,
                  left: `calc(${(lane / lanes) * 100}% + 2px)`,
                  width: `calc(${100 / lanes}% - 4px)`,
                  borderLeftColor: color,
                  backgroundColor: `color-mix(in oklab, ${color} 16%, var(--background))`,
                }}
              >
                <div className="min-w-0 flex-1">
                  <p className={cn("truncate font-medium", it.status === "missed" && "line-through")}>{title}</p>
                  {h >= 40 && <p className="truncate text-[11px] text-muted-foreground tabular-nums">{timeText(it.start, it.end)}</p>}
                </div>
                {h >= 34 && lanes <= 2 && <Marks status={it.status} onChange={(st) => mark(it, st)} />}
              </DragBox>
            );
          })}
          {isToday && now >= fromH * 60 && now < end * 60 && (
            <div className="pointer-events-none absolute inset-x-0 z-10 h-0.5 bg-red-500" style={{ top: top(now) }}>
              <span className="absolute -top-1 -left-1 size-2.5 rounded-full bg-red-500" />
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

export default function TodayPage() {
  const { state } = useStore();
  const { openTask } = useTaskDialog();
  const panel = usePanel();
  const today = state.today;
  const [events, setEvents] = useState<CalendarEvent[]>([]);
  const v = state.versions;
  const [mode, setMode] = useMode();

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
      <DragBox
        key={t.id}
        id={`task:${t.id}`}
        disabled={mode !== "time"}
        role="button"
        tabIndex={0}
        onClick={() => openTask(t.id)}
        onKeyDown={(e) => e.key === "Enter" && openTask(t.id)}
        className={cn(
          "flex cursor-pointer items-center gap-2 rounded-lg border bg-card px-2.5 py-2 hover:bg-accent/40",
          panel.current?.kind === "task" && panel.current.id === t.id && "ring-2 ring-primary/60",
        )}
      >
        {mode === "time" && <GripVertical className="-ml-1 size-3.5 shrink-0 text-muted-foreground/60" aria-hidden />}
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
      </DragBox>
    );
  };

  /** One item of the list (and the all-day row of the time view). */
  const row = (it: Item) => {
                const isPart = it.kind === "part";
                const title = isPart ? it.task.title : it.event.title;
                const meta = !isPart ? kindMeta(it.event.kind) : null;
                const Icon = meta?.icon;
                const parts = isPart && it.task.blocks.length > 1 ? `${it.task.blocks.findIndex((b) => b.id === it.block.id) + 1}/${it.task.blocks.length}` : null;
                return (
                  <DragBox
                    key={it.key}
                    id={isPart ? `part:${it.block.id}` : `event:${it.event.id}`}
                    disabled={mode !== "time" || !isPart || !!it.block.endDate}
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
                  </DragBox>
                );
  };

  // Drag and drop (time view): a part or a task onto the hour grid sets its time today; onto "Tüm gün" removes the time.
  const sensors = useSensors(
    useSensor(MouseSensor, { activationConstraint: { distance: 4 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 250, tolerance: 8 } }),
  );
  const gridRef = useRef<HTMLDivElement | null>(null);
  const fromRef = useRef(7);
  const [drag, setDrag] = useState<DragInfo | null>(null);

  const dragged = (id: string) => {
    const [kind, raw] = id.split(":");
    const n = Number(raw);
    if (kind === "part") {
      const it = items.find((i) => i.kind === "part" && i.block.id === n);
      return it?.kind === "part" ? { title: it.task.title, block: it.block, task: it.task } : null;
    }
    const t = state.tasks[n];
    return t ? { title: t.title, block: null, task: t } : null;
  };
  /** Length in minutes kept by a move: the part's own length, else one hour. */
  const lengthOf = (b: TaskBlock | null) => (b?.startTime && b.endTime && b.endTime > b.startTime ? toMin(b.endTime) - toMin(b.startTime) : 60);
  /** Start minute from the dragged box's top edge on the grid, snapped to 15 minutes. */
  const dropMinute = (e: DragMoveEvent | DragEndEvent, dur: number): number | null => {
    const rect = e.active.rect.current.translated;
    const g = gridRef.current?.getBoundingClientRect();
    if (!rect || !g) return null;
    const raw = fromRef.current * 60 + ((rect.top - g.top) / HOUR_PX) * 60;
    return Math.max(0, Math.min(Math.round(raw / SNAP) * SNAP, 24 * 60 - SNAP - Math.min(dur, 24 * 60 - SNAP)));
  };
  const at = (e: DragMoveEvent | DragEndEvent): { min: number | null; label: string | null } => {
    const d = dragged(String(e.active.id));
    if (!d) return { min: null, label: null };
    if (e.over?.id === "allday") return { min: null, label: "Tüm gün" };
    if (e.over?.id !== "grid") return { min: null, label: null };
    const dur = lengthOf(d.block);
    const min = dropMinute(e, dur);
    return min === null ? { min, label: null } : { min, label: `${minutesToTime(min)}–${minutesToTime(Math.min(min + dur, 24 * 60 - 1))}` };
  };
  const onDragStart = (e: DragStartEvent) => {
    const d = dragged(String(e.active.id));
    if (d) setDrag({ id: String(e.active.id), title: d.title, at: null });
  };
  const onDragMove = (e: DragMoveEvent) => {
    const { label } = at(e);
    setDrag((x) => (x && x.at !== label ? { ...x, at: label } : x));
  };
  const onDragEnd = (e: DragEndEvent) => {
    setDrag(null);
    const d = dragged(String(e.active.id));
    if (!d || !e.over) return;
    const { min } = at(e);
    const toGrid = e.over.id === "grid" && min !== null;
    const times = toGrid ? { startTime: minutesToTime(min!), endTime: minutesToTime(Math.min(min! + lengthOf(d.block), 24 * 60 - 1)) } : { startTime: null, endTime: null };
    if (d.block) {
      if (!toGrid && !d.block.startTime) return;
      void api.patch(`/api/blocks/${d.block.id}`, { date: today, ...times });
    } else if (!toGrid) void takeToday(d.task);
    else {
      // A task to take: its single later part moves to today at this time; else a new part.
      const only = d.task.blocks.length === 1 ? d.task.blocks[0] : null;
      if (only && only.status === "planned" && only.date > today && !only.endDate) void api.patch(`/api/blocks/${only.id}`, { date: today, ...times });
      else void api.post(`/api/tasks/${d.task.id}/blocks`, { date: today, ...times });
    }
  };

  const open = (it: Item) =>
    it.kind === "part" ? openTask(it.task.id, { blockId: it.block.id }) : panel.open({ kind: "event", draft: { ...it.event } });
  const mark = (it: Item, s: MarkStatus) => (it.kind === "part" ? markPart(it.block, s) : markEvent(it.event, s));

  return (
    <div className="mx-auto max-w-6xl space-y-4">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <h2 className="flex items-center gap-2 text-lg font-semibold">
          <Sun className="size-5 text-amber-500" /> {longDate(today)}
        </h2>
        <span className="text-sm text-muted-foreground">
          {items.length} iş · {doneCount} işaretli{plannedSp > 0 && ` · ${fmtSp(doneSp)}/${fmtSp(plannedSp)} SP`}
        </span>
        <div className="ml-auto flex flex-wrap items-center gap-2">
          <ModeTabs mode={mode} onChange={setMode} />
          <ViewTabs />
        </div>
      </div>

      <MotivationBanner />

      <DndContext sensors={sensors} onDragStart={onDragStart} onDragMove={onDragMove} onDragEnd={onDragEnd} onDragCancel={() => setDrag(null)}>
      <div className="grid grid-cols-[minmax(0,1fr)] gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,24rem)]">
        <section className="space-y-2">
          <h3 className="text-sm font-medium">Bugün</h3>
          <p className="text-xs text-muted-foreground">
            {mode === "time" ? "Günün saatleri. Bir işe dokunarak aç; ✓ yapıldı, ✕ yapılmadı." : "Bugüne yerleştirilmiş görev parçaları ve etkinlikler. ✓ yapıldı, ✕ yapılmadı."}
          </p>
          {items.length === 0 ? (
            <EmptyState title="Bugün için plan yok.">
              <p className="text-xs text-muted-foreground">Sağdaki listeden "Bugüne al" ile görev ekleyin.</p>
            </EmptyState>
          ) : mode === "time" ? (
            <TimeView items={items} today={today} row={row} open={open} mark={mark} gridRef={gridRef} fromRef={fromRef} drag={drag} />
          ) : (
            <div className="space-y-1.5">
              {items.map(row)}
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
      <DragOverlay dropAnimation={null}>
        {drag && (
          <div className="flex w-64 max-w-[80vw] items-center gap-2 rounded-lg border bg-card px-3 py-2 text-sm shadow-lg">
            <span className="min-w-0 flex-1 truncate font-medium">{drag.title}</span>
            {drag.at && <span className="shrink-0 text-xs text-primary tabular-nums">{drag.at}</span>}
          </div>
        )}
      </DragOverlay>
      </DndContext>
    </div>
  );
}
