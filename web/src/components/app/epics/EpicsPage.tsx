// Epics: a big goal that groups tasks. Cards with progress; a click opens the epic in the detail panel. See openwiki/epics.md.
import type { EpicSummary } from "@shared/types.ts";
import { Check, Plus } from "lucide-react";
import { useMemo, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { Switch } from "@/components/ui/switch";
import { useStore } from "@/lib/store";
import { cn } from "@/lib/utils";
import { EmptyState } from "../common";
import { usePanel } from "../DetailPanel";
import { useTaskDialog } from "../TaskDialog";
import { COLORS, EpicForm, ProgressBar, useEpicSummaries, type Draft } from "./EpicDetail";

export default function EpicsPage({ workOnly = false }: { workOnly?: boolean }) {
  const all = useEpicSummaries();
  const list = all && workOnly ? all.filter((e) => e.isWork) : all;
  const panel = usePanel();
  const [showDone, setShowDone] = useState(false);
  const [draft, setDraft] = useState<Draft | null>(null);
  const selected = panel.current?.kind === "epic" ? panel.current.id : null;
  const shown = (list ?? []).filter((e) => showDone || e.status === "open" || e.id === selected);
  const doneCount = (list ?? []).filter((e) => e.status === "done").length;

  return (
    <div className="mx-auto max-w-5xl space-y-3">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <p className="text-sm text-muted-foreground">{workOnly ? "İş görevlerini projelerde toplayın." : "Görevleri büyük hedeflerde toplayın."}</p>
        {doneCount > 0 && (
          <label className="flex items-center gap-2 text-xs text-muted-foreground">
            <Switch checked={showDone} onCheckedChange={setShowDone} /> Tamamlananlar ({doneCount})
          </label>
        )}
        <Button size="sm" className="ml-auto" onClick={() => setDraft({ title: "", description: "", color: COLORS[0], ...(workOnly ? { isWork: true } : {}) })}>
          <Plus className="size-4" /> {workOnly ? "Yeni proje" : "Yeni epik"}
        </Button>
      </div>
      {list === null ? (
        <p className="text-sm text-muted-foreground">Yükleniyor…</p>
      ) : shown.length === 0 ? (
        workOnly ? (
          <EmptyState title="Henüz iş projesi yok.">
            <p className="max-w-sm text-sm text-muted-foreground">Var olan bir epiği de düzenle penceresinden İş projesi yapabilirsin.</p>
          </EmptyState>
        ) : (
          <EmptyState title="Henüz epik yok.">
            <Button variant="outline" size="sm" onClick={() => setDraft({ title: "Ev taşıma", description: "", color: COLORS[0] })}>
              Örnek: Ev taşıma
            </Button>
          </EmptyState>
        )
      ) : (
        <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
          {shown.map((e) =>
            workOnly ? (
              <WorkProjectCard key={e.id} e={e} selected={e.id === selected} onOpen={() => panel.open({ kind: "epic", id: e.id })} />
            ) : (
            <button
              key={e.id}
              onClick={() => panel.open({ kind: "epic", id: e.id })}
              className={cn(
                "w-full space-y-2 rounded-lg border bg-card p-3 text-left transition-colors hover:bg-accent/50",
                e.id === selected && "ring-2 ring-primary/60",
                e.status === "done" && "opacity-60",
              )}
              style={{ borderLeft: `3px solid ${e.color}` }}
            >
              <p className="flex items-center gap-2 text-sm font-medium">
                <span className="truncate">{e.title}</span>
                {e.status === "done" && <Check className="size-3.5 shrink-0 text-emerald-600" />}
              </p>
              {e.description && <p className="line-clamp-2 text-xs text-muted-foreground">{e.description}</p>}
              <ProgressBar e={e} />
            </button>
            ),
          )}
        </div>
      )}
      <Dialog open={!!draft} onOpenChange={(o) => !o && setDraft(null)}>
        <DialogContent className="gap-0 p-0 sm:max-w-md" onOpenAutoFocus={(ev) => ev.preventDefault()}>
          {draft && (
            <EpicForm
              draft={draft}
              onClose={(saved) => {
                setDraft(null);
                if (saved && !draft.id) panel.open({ kind: "epic", id: saved.id });
              }}
            />
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}

const PREVIEW = 3;

function WorkProjectCard({ e, selected, onOpen }: { e: EpicSummary; selected: boolean; onOpen: () => void }) {
  const { state, createTask } = useStore();
  const { openTask } = useTaskDialog();
  const [title, setTitle] = useState("");
  const [busy, setBusy] = useState(false);
  const [added, setAdded] = useState<string | null>(null);
  const input = useRef<HTMLInputElement>(null);
  const tasks = useMemo(
    () =>
      Object.values(state.tasks)
        .filter((t) => t.epicId === e.id && !t.cancelledAt)
        .sort((a, b) => Number(a.status === "done") - Number(b.status === "done") || b.createdAt.localeCompare(a.createdAt)),
    [state.tasks, e.id],
  );
  const shown = tasks.slice(0, PREVIEW);
  const more = Math.max(0, e.taskCount - shown.length);
  const add = async (ev: { preventDefault(): void }) => {
    ev.preventDefault();
    const t = title.trim();
    if (!t || busy) return;
    setBusy(true);
    try {
      await createTask({ title: t, epicId: e.id, isWork: true, sprintId: null, assigneeIds: state.me ? [state.me.id] : [] });
      setTitle("");
      setAdded(t);
    } finally {
      setBusy(false);
      input.current?.focus();
    }
  };
  return (
    <div
      className={cn("w-full space-y-2 rounded-lg border bg-card p-3", selected && "ring-2 ring-primary/60", e.status === "done" && "opacity-60")}
      style={{ borderLeft: `3px solid ${e.color}` }}
    >
      <button onClick={onOpen} className="w-full space-y-2 text-left">
        <p className="flex items-center gap-2 text-sm font-medium hover:underline">
          <span className="truncate">{e.title}</span>
          {e.status === "done" && <Check className="size-3.5 shrink-0 text-emerald-600" />}
        </p>
        {e.description && <p className="line-clamp-2 text-xs text-muted-foreground">{e.description}</p>}
        <ProgressBar e={e} />
      </button>
      {shown.length > 0 && (
        <ul className="space-y-1">
          {shown.map((t) => (
            <li key={t.id}>
              <button
                onClick={() => openTask(t.id)}
                className={cn(
                  "flex w-full min-w-0 items-center gap-1.5 rounded px-1 text-left text-xs hover:bg-accent/50",
                  t.status === "done" ? "text-muted-foreground line-through" : "text-foreground/90",
                )}
              >
                <span className={cn("size-1.5 shrink-0 rounded-[2px]", t.status === "done" ? "bg-emerald-500" : t.status === "in_progress" ? "bg-amber-500" : "bg-border")} />
                <span className="truncate">{t.title}</span>
              </button>
            </li>
          ))}
          {more > 0 && (
            <li>
              <button onClick={onOpen} className="px-1 text-[11px] text-muted-foreground hover:text-foreground">
                +{more} görev daha
              </button>
            </li>
          )}
        </ul>
      )}
      <form onSubmit={add} className="space-y-1">
        <div className="flex items-center gap-1.5 rounded-md border border-dashed px-2 focus-within:border-solid focus-within:border-ring">
          <Plus className="size-3.5 shrink-0 text-muted-foreground" />
          <input
            ref={input}
            value={title}
            onChange={(ev) => {
              setTitle(ev.target.value);
              setAdded(null);
            }}
            placeholder="Görev ekle…"
            maxLength={200}
            readOnly={busy}
            className="h-7 min-w-0 flex-1 bg-transparent text-xs outline-none placeholder:text-muted-foreground"
          />
        </div>
        {added && <p className="truncate text-[11px] text-emerald-600">✓ Backlog'a eklendi: {added}</p>}
      </form>
    </div>
  );
}
