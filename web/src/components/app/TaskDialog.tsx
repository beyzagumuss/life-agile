// Task dialog: new-task form and the read-first task view (TaskView.tsx).
import type { Task } from "@shared/types.ts";
import { CalendarDays, Layers3 } from "lucide-react";
import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { Sparkles } from "lucide-react";
import { api } from "@/lib/api";
import { fmtSp } from "./common";
import { Button } from "@/components/ui/button";
import { EventForm, type EventDraft } from "./calendar/EventDialog";
import { HabitLogForm, type HabitLogDraft } from "./calendar/HabitLogForm";
import { PanelProvider, PanelDescription as DialogDescription, PanelFooter as DialogFooter, PanelHeader as DialogHeader, PanelTitle as DialogTitle, usePanel, type PanelContent } from "./DetailPanel";
import { EpicDetail } from "./epics/EpicDetail";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { shortDate } from "@/lib/dates";
import { focusTask, useStore } from "@/lib/store";
import { DatePicker } from "./DatePicker";
import { TimePicker } from "./TimePicker";
import { Choice, Muted, PopoverValue, taskFields, TaskView } from "./TaskView";

export type TaskDraft = Partial<Task> & { assigneeIds?: number[]; unplanned?: boolean; endDate?: string | null };

interface DialogApi {
  /** Opens a task. blockId: the calendar part it was opened from (shows the part line with done/missed). */
  openTask: (id: number, ctx?: { blockId?: number }) => void;
  openNew: (defaults?: TaskDraft) => void;
}

const Ctx = createContext<DialogApi | null>(null);

export function useTaskDialog(): DialogApi {
  const v = useContext(Ctx);
  if (!v) throw new Error("useTaskDialog outside provider");
  return v;
}

export function TaskDialogProvider({ page, children }: { page: string; children: ReactNode }) {
  // Presence: the partner sees which task is open.
  const onChange = useCallback((c: PanelContent | null) => focusTask(page, c?.kind === "task" ? c.id : null), [page]);
  return (
    <PanelProvider onChange={onChange}>
      <TaskApi>{children}</TaskApi>
    </PanelProvider>
  );
}

/** openTask / openNew on top of the detail panel. From an epic, a task opens on top of it (back arrow returns). */
function TaskApi({ children }: { children: ReactNode }) {
  const panel = usePanel();
  const fromEpic = panel.current?.kind === "epic";
  const show = fromEpic ? panel.push : panel.open;
  const openTask = useCallback((id: number, ctx?: { blockId?: number }) => show({ kind: "task", id, blockId: ctx?.blockId }), [show]);
  const openNew = useCallback((draft: TaskDraft = {}) => show({ kind: "newTask", draft }), [show]);
  return <Ctx.Provider value={{ openTask, openNew }}>{children}</Ctx.Provider>;
}

/** Content of the detail panel for each kind. */
export function renderPanelContent(c: PanelContent, close: () => void): ReactNode {
  switch (c.kind) {
    case "task":
      return <TaskView id={c.id} blockId={c.blockId} onClose={close} />;
    case "newTask":
      return <NewTask draft={c.draft as TaskDraft} onClose={close} />;
    case "event":
      return <EventForm draft={c.draft as EventDraft} onClose={close} />;
    case "habit":
      return <HabitLogForm draft={c.draft as HabitLogDraft} onClose={close} />;
    case "epic":
      return <EpicDetail id={c.id} onClose={close} />;
  }
}

/** New task: the same layout as the task view (title, owner · status · points, badges), filled before it exists. */
function NewTask({ draft, onClose }: { draft: TaskDraft; onClose: () => void }) {
  const { state, createTask } = useStore();
  const [task, setTask] = useState<TaskDraft>({
    status: "todo",
    priority: 1, // default "Düşük"
    sprintId: null,
    sp: null,
    categoryId: null,
    dueDate: null,
    assigneeIds: state.me ? [state.me.id] : [],
    ...draft,
  });
  const [title, setTitle] = useState(draft.title ?? "");
  const [busy, setBusy] = useState(false);
  const set = (p: TaskDraft) => setTask((t) => ({ ...t, ...p }));
  const sug = useSuggestion(title, task, set, draft);
  const f = taskFields(
    {
      assigneeIds: task.assigneeIds ?? [],
      status: task.status ?? "todo",
      sp: task.sp ?? null,
      categoryId: task.categoryId ?? null,
      epicId: task.epicId ?? null,
      priority: task.priority ?? 1,
      dueDate: task.dueDate ?? null,
    },
    (p) => {
      sug.touch(p);
      set(p as TaskDraft);
    },
    state,
  );
  const sprintOptions = [
    { key: "backlog", value: null as number | null, label: <>Backlog</> },
    ...(state.activeSprint ? [{ key: "a", value: state.activeSprint.id as number | null, label: <>Sprint {state.activeSprint.number} · aktif</> }] : []),
    ...(state.plannedSprint ? [{ key: "p", value: state.plannedSprint.id as number | null, label: <>Sprint {state.plannedSprint.number} · planlanan</> }] : []),
  ];
  const sprintLabel = sprintOptions.find((o) => o.value === (task.sprintId ?? null))?.label ?? <>Backlog</>;
  const submit = async (e?: { preventDefault(): void }) => {
    e?.preventDefault();
    if (!title.trim() || busy) return;
    setBusy(true);
    try {
      await createTask({ ...task, title: title.trim(), assigneeIds: task.assigneeIds ?? [] });
      onClose();
    } finally {
      setBusy(false);
    }
  };
  return (
    <form onSubmit={submit}>
      <DialogHeader className="space-y-1 border-b p-4 pr-12">
        <DialogTitle className="sr-only">Yeni görev</DialogTitle>
        <DialogDescription className="sr-only">Görev bilgilerini girin.</DialogDescription>
        <input
          autoFocus
          placeholder="Görev başlığı"
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          className="-mx-2 w-[calc(100%+1rem)] rounded-md bg-transparent px-2 py-1 text-lg font-semibold outline-none placeholder:text-muted-foreground/60 focus:bg-accent/40"
        />
        <div className="-ml-1 flex flex-wrap items-center text-sm text-muted-foreground">
          {f.owner("inline")}
          <span className="px-0.5">·</span>
          {f.status("inline")}
          <span className="px-0.5">·</span>
          {f.sp("inline")}
        </div>
      </DialogHeader>
      <div className="space-y-4 p-4">
        <div className="flex flex-wrap gap-1.5">
          {f.category("pill")}
          {f.epic("pill")}
          {f.priority("pill")}
          {f.due("pill")}
          <ScheduleBadge task={task} onChange={set} />
          <Choice
            look="pill"
            value={task.sprintId ?? null}
            options={sprintOptions}
            onSelect={(sprintId) => set({ sprintId })}
            display={
              <>
                <Layers3 className="size-3.5 text-muted-foreground" />
                {sprintLabel}
              </>
            }
          />
        </div>
        <SuggestionLine sug={sug} categoryName={state.categories.find((c) => c.id === task.categoryId)?.name} sp={task.sp ?? null} onPick={(categoryId) => {
          sug.touch({ categoryId });
          set({ categoryId });
        }} />
        <Textarea
          placeholder="Açıklama ekle…"
          rows={2}
          value={task.description ?? ""}
          onChange={(e) => set({ description: e.target.value })}
          className="resize-none border-dashed shadow-none"
        />
      </div>
      <DialogFooter className="border-t p-4">
        <Button type="button" variant="ghost" onClick={onClose}>
          Vazgeç
        </Button>
        <Button type="submit" disabled={!title.trim() || busy}>
          Oluştur
        </Button>
      </DialogFooter>
    </form>
  );
}

/** Day and time of the new task (its first calendar part). */
function ScheduleBadge({ task, onChange }: { task: TaskDraft; onChange: (patch: TaskDraft) => void }) {
  const label = task.date
    ? task.endDate
      ? `${shortDate(task.date)} – ${shortDate(task.endDate)}`
      : `${shortDate(task.date)}${task.startTime ? ` ${task.startTime}${task.endTime ? `–${task.endTime}` : ""}` : ""}`
    : null;
  return (
    <PopoverValue
      look="pill"
      width="w-72"
      display={
        <>
          <CalendarDays className="size-3.5 text-muted-foreground" />
          {label ?? <Muted>Takvimde yok</Muted>}
        </>
      }
    >
      {() => (
        <div className="space-y-3">
          <div className="space-y-1.5">
            <Label className="text-xs text-muted-foreground">Gün</Label>
            <DatePicker
              clearable
              placeholder="Gün yok"
              value={task.date ?? null}
              onChange={(date) => onChange({ date, ...(date ? {} : { startTime: null, endTime: null, endDate: null }) })}
            />
          </div>
          <div className="space-y-1.5">
            <Label className="text-xs text-muted-foreground">Bitiş günü (birden çok gün)</Label>
            <DatePicker
              clearable
              placeholder="Tek gün"
              disabled={!task.date || !!task.startTime}
              value={task.endDate ?? null}
              onChange={(endDate) => onChange({ endDate: endDate && task.date && endDate > task.date ? endDate : null })}
            />
          </div>
          <div className="grid grid-cols-2 gap-2">
            <div className="space-y-1.5">
              <Label className="text-xs text-muted-foreground">Başlangıç</Label>
              <TimePicker disabled={!task.date || !!task.endDate} value={task.startTime} onChange={(startTime) => onChange({ startTime })} />
            </div>
            <div className="space-y-1.5">
              <Label className="text-xs text-muted-foreground">Bitiş</Label>
              <TimePicker disabled={!task.startTime} value={task.endTime} near={task.startTime} onChange={(endTime) => onChange({ endTime })} />
            </div>
          </div>
        </div>
      )}
    </PopoverValue>
  );
}

interface SuggestResult {
  categoryId: number | null;
  newCategory: string | null;
  sp: number | null;
  source: "local" | "gemini" | "none";
}

/**
 * Category and SP suggestion while the user types (openwiki/suggest.md). It fills a field only when it is empty
 * and the user has not picked a value in this form; a later suggestion may replace an earlier one.
 */
function useSuggestion(title: string, task: TaskDraft, set: (p: TaskDraft) => void, draft: TaskDraft) {
  const touched = useRef(new Set<string>([...(draft.categoryId != null ? ["categoryId"] : []), ...(draft.sp != null ? ["sp"] : [])]));
  const [filled, setFilled] = useState<{ categoryId: boolean; sp: boolean }>({ categoryId: false, sp: false });
  const [newCategory, setNewCategory] = useState<string | null>(null);
  const seq = useRef(0);
  const taskRef = useRef(task);
  taskRef.current = task;
  const filledRef = useRef(filled);
  filledRef.current = filled;
  const description = task.description ?? "";

  useEffect(() => {
    const text = `${title} ${description}`.trim();
    if (text.length < 3) return;
    const id = ++seq.current;
    const timer = setTimeout(async () => {
      let s: SuggestResult;
      try {
        s = await api.post<SuggestResult>("/api/suggest", { title, description });
      } catch {
        return;
      }
      if (id !== seq.current) return; // an older answer
      const t = taskRef.current;
      const was = filledRef.current;
      const patch: TaskDraft = {};
      const next = { ...was };
      if (!touched.current.has("categoryId") && (t.categoryId == null || was.categoryId)) {
        patch.categoryId = s.categoryId;
        next.categoryId = s.categoryId != null;
      }
      if (!touched.current.has("sp") && (t.sp == null || was.sp)) {
        patch.sp = s.sp;
        next.sp = s.sp != null;
      }
      setNewCategory(s.newCategory && !touched.current.has("categoryId") ? s.newCategory : null);
      setFilled(next);
      if (Object.keys(patch).length) set(patch);
    }, 600);
    return () => clearTimeout(timer);
  }, [title, description]);

  /** The user picked a value: never overwrite it, and drop its ✨ mark. */
  const touch = (p: TaskDraft) => {
    for (const k of ["categoryId", "sp"] as const) {
      if (k in p) {
        touched.current.add(k);
        setFilled((f) => ({ ...f, [k]: false }));
        if (k === "categoryId") setNewCategory(null);
      }
    }
  };
  return { filled, newCategory, touch };
}

const NEW_CATEGORY_COLORS = ["#0ea5e9", "#f97316", "#a855f7", "#14b8a6", "#eab308", "#ec4899"];

function SuggestionLine({
  sug,
  categoryName,
  sp,
  onPick,
}: {
  sug: ReturnType<typeof useSuggestion>;
  categoryName: string | undefined;
  sp: number | null;
  onPick: (categoryId: number) => void;
}) {
  const [creating, setCreating] = useState(false);
  const parts = [sug.filled.categoryId && categoryName, sug.filled.sp && sp != null && `${fmtSp(sp)} SP`].filter(Boolean);
  if (parts.length === 0 && !sug.newCategory) return null;
  const create = async () => {
    if (!sug.newCategory || creating) return;
    setCreating(true);
    try {
      const name = sug.newCategory;
      const color = NEW_CATEGORY_COLORS[name.length % NEW_CATEGORY_COLORS.length];
      const list = await api.post<{ id: number; name: string }[]>("/api/categories", { name, color });
      const made = list.find((c) => c.name === name);
      if (made) onPick(made.id);
    } finally {
      setCreating(false);
    }
  };
  return (
    <div className="-mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted-foreground">
      <Sparkles className="size-3.5 text-amber-500" />
      {parts.length > 0 && <span title="Öneri — değiştirebilirsiniz">Öneri: {parts.join(" · ")}</span>}
      {sug.newCategory && (
        <button
          type="button"
          onClick={() => void create()}
          disabled={creating}
          className="rounded-full border border-dashed px-2 py-0.5 text-foreground hover:bg-accent"
        >
          + {sug.newCategory} kategorisi oluştur
        </button>
      )}
    </div>
  );
}
