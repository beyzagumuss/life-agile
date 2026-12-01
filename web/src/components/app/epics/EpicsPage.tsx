// Epics: a big goal that groups tasks. List with progress; a click shows the epic's tasks. See openwiki/epics.md.
import type { Epic, EpicSummary, Task, TaskStatus } from "@shared/types.ts";
import { ArrowLeft, Check, Layers3, Pencil, Plus, RotateCcw, Trash2 } from "lucide-react";
import { useCallback, useEffect, useMemo, useState } from "react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { api } from "@/lib/api";
import { useStore } from "@/lib/store";
import { STATUS_LABEL } from "@/lib/strings";
import { cn } from "@/lib/utils";
import { EmptyState, EpicMark, fmtSp } from "../common";
import { useConfirm } from "../ConfirmDialog";
import { compareTasks, TaskCard } from "../TaskCard";
import { useTaskDialog } from "../TaskDialog";

const COLORS = ["#6366f1", "#0ea5e9", "#10b981", "#f59e0b", "#ef4444", "#ec4899", "#8b5cf6", "#64748b"];
const GROUPS: TaskStatus[] = ["in_progress", "todo", "done"];

type Draft = Pick<Epic, "title" | "description" | "color"> & { id?: number };

function selectedFromUrl(): number | null {
  const n = Number(new URLSearchParams(window.location.search).get("epic"));
  return Number.isInteger(n) && n > 0 ? n : null;
}

function selectInUrl(id: number | null) {
  const url = new URL(window.location.href);
  if (id) url.searchParams.set("epic", String(id));
  else url.searchParams.delete("epic");
  window.history.replaceState(null, "", url);
}

function ProgressBar({ e }: { e: EpicSummary }) {
  // SP when the tasks are estimated, else the task count.
  const bySp = e.totalSp > 0;
  const done = bySp ? e.doneSp : e.doneCount;
  const total = bySp ? e.totalSp : e.taskCount;
  const pct = total ? Math.round((done / total) * 100) : 0;
  return (
    <div className="space-y-1">
      <div className="h-1.5 rounded-full bg-muted">
        <div className="h-full rounded-full" style={{ width: `${pct}%`, backgroundColor: e.color }} />
      </div>
      <p className="flex justify-between text-[11px] text-muted-foreground tabular-nums">
        <span>
          {e.doneCount}/{e.taskCount} görev{bySp && ` · ${fmtSp(e.doneSp)}/${fmtSp(e.totalSp)} SP`}
        </span>
        <span>%{pct}</span>
      </p>
    </div>
  );
}

function EpicForm({ draft, onClose }: { draft: Draft; onClose: (saved?: Epic) => void }) {
  const [d, setD] = useState<Draft>(draft);
  const [busy, setBusy] = useState(false);
  const save = async (ev: { preventDefault(): void }) => {
    ev.preventDefault();
    if (!d.title.trim() || busy) return;
    setBusy(true);
    try {
      const body = { title: d.title, description: d.description, color: d.color };
      const epic = d.id ? await api.patch<Epic>(`/api/epics/${d.id}`, body) : await api.post<Epic>("/api/epics", body);
      onClose(epic);
    } finally {
      setBusy(false);
    }
  };
  return (
    <form onSubmit={save}>
      <DialogHeader className="border-b p-4">
        <DialogTitle>{d.id ? "Epiki düzenle" : "Yeni epik"}</DialogTitle>
        <DialogDescription>Epik, görevleri bir araya toplayan büyük bir hedeftir.</DialogDescription>
      </DialogHeader>
      <div className="space-y-4 p-4">
        <div className="space-y-1.5">
          <Label htmlFor="epic-title">Başlık</Label>
          <Input id="epic-title" autoFocus={!d.id} value={d.title} onChange={(e) => setD({ ...d, title: e.target.value })} placeholder="Örnek: Ev taşıma" />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="epic-desc">Açıklama</Label>
          <Textarea id="epic-desc" rows={3} value={d.description} onChange={(e) => setD({ ...d, description: e.target.value })} />
        </div>
        <div className="space-y-1.5">
          <Label>Renk</Label>
          <div className="flex flex-wrap items-center gap-2">
            {COLORS.map((c) => (
              <button
                key={c}
                type="button"
                onClick={() => setD({ ...d, color: c })}
                className={cn("size-7 rounded-md ring-offset-2 ring-offset-background", d.color === c && "ring-2 ring-foreground")}
                style={{ backgroundColor: c }}
                aria-label={c}
              />
            ))}
            <input type="color" value={d.color} onChange={(e) => setD({ ...d, color: e.target.value })} className="size-7 rounded border bg-transparent" aria-label="Özel renk" />
          </div>
        </div>
      </div>
      <DialogFooter className="border-t p-4">
        <Button type="button" variant="ghost" onClick={() => onClose()}>
          Vazgeç
        </Button>
        <Button type="submit" disabled={!d.title.trim() || busy}>
          Kaydet
        </Button>
      </DialogFooter>
    </form>
  );
}

function EpicDetail({ epic, onBack, onEdit }: { epic: EpicSummary; onBack: () => void; onEdit: () => void }) {
  const { state } = useStore();
  const { openTask, openNew } = useTaskDialog();
  const ask = useConfirm();
  const [tasks, setTasks] = useState<Task[] | null>(null);
  const v = state.versions;

  // All tasks of the epic, closed sprints too (the store only holds open sprints and the backlog).
  useEffect(() => {
    void api.get<Task[]>(`/api/epics/${epic.id}/tasks`).then(setTasks).catch(() => setTasks([]));
  }, [epic.id, v["task.upsert"], v["task.delete"]]);

  const groups = useMemo(() => {
    const live = (tasks ?? []).map((t) => state.tasks[t.id] ?? t).filter((t) => t.epicId === epic.id);
    return {
      byStatus: GROUPS.map((s) => ({ status: s, list: live.filter((t) => t.status === s && !t.cancelledAt).sort(compareTasks) })),
      cancelled: live.filter((t) => t.cancelledAt),
    };
  }, [tasks, state.tasks, epic.id]);

  const setStatus = (status: Epic["status"]) => void api.patch(`/api/epics/${epic.id}`, { status });
  const remove = async () => {
    if (!(await ask({ title: `"${epic.title}" silinsin mi?`, description: "Görevler silinmez; sadece epikten çıkar.", destructive: true, confirmText: "Sil" })))
      return;
    await api.del(`/api/epics/${epic.id}`);
    onBack();
  };

  return (
    <div className="space-y-4">
      <div className="flex items-start gap-2">
        <Button variant="ghost" size="icon" className="size-8 shrink-0 lg:hidden" onClick={onBack} aria-label="Geri">
          <ArrowLeft className="size-4" />
        </Button>
        <div className="min-w-0 flex-1">
          <h2 className={cn("flex items-center gap-2 text-lg font-semibold", epic.status === "done" && "text-muted-foreground")}>
            <EpicMark epic={epic} className="size-3" />
            <span className="truncate">{epic.title}</span>
            {epic.status === "done" && <span className="rounded bg-muted px-1.5 text-xs font-normal">Tamamlandı</span>}
          </h2>
          {epic.description && <p className="mt-1 text-sm whitespace-pre-wrap text-muted-foreground">{epic.description}</p>}
        </div>
        <Button variant="ghost" size="icon" className="size-8" onClick={onEdit} aria-label="Düzenle">
          <Pencil className="size-4" />
        </Button>
        <Button variant="ghost" size="icon" className="size-8" onClick={() => void remove()} aria-label="Sil">
          <Trash2 className="size-4" />
        </Button>
      </div>
      <ProgressBar e={epic} />
      <div className="flex flex-wrap gap-2">
        <Button size="sm" onClick={() => openNew({ epicId: epic.id })}>
          <Plus className="size-4" /> Görev ekle
        </Button>
        {epic.status === "open" ? (
          <Button size="sm" variant="outline" onClick={() => setStatus("done")}>
            <Check className="size-4" /> Epiki tamamla
          </Button>
        ) : (
          <Button size="sm" variant="outline" onClick={() => setStatus("open")}>
            <RotateCcw className="size-4" /> Yeniden aç
          </Button>
        )}
      </div>
      {tasks === null ? (
        <p className="text-sm text-muted-foreground">Yükleniyor…</p>
      ) : groups.byStatus.every((g) => g.list.length === 0) && groups.cancelled.length === 0 ? (
        <EmptyState title="Bu epike bağlı görev yok.">
          <p className="text-xs text-muted-foreground">Görev açıp "Epik" alanından bu epiki seçin.</p>
        </EmptyState>
      ) : (
        <div className="space-y-4">
          {groups.byStatus
            .filter((g) => g.list.length > 0)
            .map((g) => (
              <section key={g.status} className="space-y-1.5">
                <h3 className="text-xs font-medium text-muted-foreground">
                  {STATUS_LABEL[g.status]} ({g.list.length})
                </h3>
                {g.list.map((t) => (
                  <TaskCard key={t.id} task={t} showEpic={false} onClick={() => openTask(t.id)} />
                ))}
              </section>
            ))}
          {groups.cancelled.length > 0 && (
            <section className="space-y-1.5">
              <h3 className="text-xs font-medium text-muted-foreground">İptal ({groups.cancelled.length})</h3>
              {groups.cancelled.map((t) => (
                <TaskCard key={t.id} task={t} showEpic={false} onClick={() => openTask(t.id)} />
              ))}
            </section>
          )}
        </div>
      )}
    </div>
  );
}

export default function EpicsPage() {
  const { state } = useStore();
  const [list, setList] = useState<EpicSummary[] | null>(null);
  const [selected, setSelected] = useState<number | null>(selectedFromUrl);
  const [showDone, setShowDone] = useState(false);
  const [draft, setDraft] = useState<Draft | null>(null);
  const v = state.versions;

  const load = useCallback(() => {
    void api.get<EpicSummary[]>("/api/epics").then(setList);
  }, []);
  useEffect(load, [load, v["epic.upsert"], v["epic.delete"], v["task.upsert"], v["task.delete"]]);

  const select = (id: number | null) => {
    setSelected(id);
    selectInUrl(id);
  };
  const current = list?.find((e) => e.id === selected) ?? null;
  const shown = (list ?? []).filter((e) => showDone || e.status === "open" || e.id === selected);
  const doneCount = (list ?? []).filter((e) => e.status === "done").length;

  return (
    <div className="mx-auto max-w-5xl">
      <div className={cn("grid gap-6 lg:grid-cols-[minmax(0,22rem)_minmax(0,1fr)]")}>
        <div className={cn("space-y-3", current && "hidden lg:block")}>
          <div className="flex items-center gap-2">
            <p className="text-sm text-muted-foreground">Görevleri büyük hedeflerde toplayın.</p>
            <Button size="sm" className="ml-auto" onClick={() => setDraft({ title: "", description: "", color: COLORS[0] })}>
              <Plus className="size-4" /> Yeni epik
            </Button>
          </div>
          {doneCount > 0 && (
            <label className="flex items-center gap-2 text-xs text-muted-foreground">
              <Switch checked={showDone} onCheckedChange={setShowDone} /> Tamamlananları göster ({doneCount})
            </label>
          )}
          {list === null ? (
            <p className="text-sm text-muted-foreground">Yükleniyor…</p>
          ) : shown.length === 0 ? (
            <EmptyState title="Henüz epik yok.">
              <Button variant="outline" size="sm" onClick={() => setDraft({ title: "Ev taşıma", description: "", color: COLORS[0] })}>
                Örnek: Ev taşıma
              </Button>
            </EmptyState>
          ) : (
            <div className="space-y-2">
              {shown.map((e) => (
                <button
                  key={e.id}
                  onClick={() => select(e.id)}
                  className={cn(
                    "w-full space-y-2 rounded-lg border bg-card p-3 text-left transition-colors hover:bg-accent/50",
                    e.id === selected && "border-foreground/30 bg-accent/40",
                    e.status === "done" && "opacity-60",
                  )}
                  style={{ borderLeft: `3px solid ${e.color}` }}
                >
                  <p className="flex items-center gap-2 text-sm font-medium">
                    <span className="truncate">{e.title}</span>
                    {e.status === "done" && <Check className="size-3.5 shrink-0 text-emerald-600" />}
                  </p>
                  <ProgressBar e={e} />
                </button>
              ))}
            </div>
          )}
        </div>
        <div className={cn(!current && "hidden lg:block")}>
          {current ? (
            <EpicDetail
              epic={current}
              onBack={() => select(null)}
              onEdit={() => setDraft({ id: current.id, title: current.title, description: current.description, color: current.color })}
            />
          ) : (
            <div className="flex h-48 flex-col items-center justify-center gap-2 rounded-lg border border-dashed text-sm text-muted-foreground">
              <Layers3 className="size-5" />
              Görevlerini görmek için bir epik seçin.
            </div>
          )}
        </div>
      </div>
      <Dialog open={!!draft} onOpenChange={(o) => !o && setDraft(null)}>
        <DialogContent className="gap-0 p-0 sm:max-w-md" onOpenAutoFocus={(e) => e.preventDefault()}>
          {draft && (
            <EpicForm
              draft={draft}
              onClose={(saved) => {
                setDraft(null);
                if (saved) {
                  load();
                  select(saved.id);
                }
              }}
            />
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}
