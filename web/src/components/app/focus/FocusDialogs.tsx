import type { FocusOutcome, FocusSession, InterruptReason, Task } from "@shared/types.ts";
import { Plus, X } from "lucide-react";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { api } from "@/lib/api";
import { durationLabel, onFocusUi, sessionTaskIds, type StartRequest } from "@/lib/focus";
import { useStore } from "@/lib/store";
import { INTERRUPT_LABEL, OUTCOME_LABEL } from "@/lib/strings";
import { TaskPicker } from "./TaskPicker";

const PRESETS = [25, 45, 50, 60, 90];
const EXTEND = [10, 15, 25];

function TaskChips({ ids, onRemove, first }: { ids: number[]; onRemove: (id: number) => void; first?: string }) {
  const { state } = useStore();
  return (
    <div className="flex flex-wrap gap-1.5">
      {ids.map((id, i) => (
        <span key={id} className="inline-flex max-w-full items-center gap-1 rounded-full border bg-muted/50 py-0.5 pr-1 pl-2.5 text-sm">
          <span className="truncate">{state.tasks[id]?.title ?? `#${id}`}</span>
          {i === 0 && first && <span className="text-xs text-muted-foreground">· {first}</span>}
          <button type="button" className="rounded-full p-0.5 text-muted-foreground hover:bg-accent" onClick={() => onRemove(id)} aria-label="Görevi çıkar">
            <X className="size-3.5" />
          </button>
        </span>
      ))}
    </div>
  );
}

function StartDialog({ req, onClose }: { req: StartRequest; onClose: () => void }) {
  const { state } = useStore();
  const [mode, setMode] = useState<"open" | "timed">(req.mode ?? (req.workMin ? "timed" : "open"));
  const [minutes, setMinutes] = useState(String(req.workMin ?? 50));
  const [taskIds, setTaskIds] = useState<number[]>(req.taskIds ?? []);
  const [picking, setPicking] = useState(false);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const running = state.me ? state.focus[state.me.id] : undefined;
  const workMin = Number(minutes);
  const validMin = Number.isInteger(workMin) && workMin >= 1 && workMin <= 600;

  const start = async () => {
    setBusy(true);
    try {
      await api.post("/api/focus/start", {
        mode,
        workMin: mode === "timed" ? workMin : undefined,
        taskIds,
        note: note.trim() || undefined,
        blockId: req.blockId,
      });
      onClose();
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <DialogHeader>
        <DialogTitle>Odak oturumu başlat</DialogTitle>
        <DialogDescription>Görev seçmeden de başlatabilirsin. Süre sadece çalışırken sayar.</DialogDescription>
      </DialogHeader>
      {running ? (
        <p className="rounded-md bg-muted p-3 text-sm">Zaten çalışan bir oturumun var. Önce onu bitir.</p>
      ) : (
        <div className="space-y-4">
          <ToggleGroup type="single" variant="outline" value={mode} onValueChange={(v) => v && setMode(v as "open" | "timed")} className="w-full">
            <ToggleGroupItem value="open" className="flex-1 data-[state=on]:bg-primary data-[state=on]:text-primary-foreground">
              Açık uçlu
            </ToggleGroupItem>
            <ToggleGroupItem value="timed" className="flex-1 data-[state=on]:bg-primary data-[state=on]:text-primary-foreground">
              Süreli
            </ToggleGroupItem>
          </ToggleGroup>
          {mode === "timed" && (
            <div className="space-y-2">
              <div className="flex flex-wrap gap-1.5">
                {PRESETS.map((p) => (
                  <Button key={p} type="button" size="sm" variant={workMin === p ? "default" : "outline"} onClick={() => setMinutes(String(p))}>
                    {p} dk
                  </Button>
                ))}
              </div>
              <label className="flex items-center gap-2 text-sm text-muted-foreground">
                <Input type="number" min={1} max={600} value={minutes} onChange={(e) => setMinutes(e.target.value)} className="h-8 w-24" />
                dakika
              </label>
            </div>
          )}
          <div className="space-y-2">
            <p className="text-sm font-medium">Görevler</p>
            {taskIds.length > 0 && <TaskChips ids={taskIds} first="önce bu" onRemove={(id) => setTaskIds(taskIds.filter((x) => x !== id))} />}
            {picking ? (
              <TaskPicker
                exclude={taskIds}
                onPick={(t) => {
                  setTaskIds([...taskIds, t.id]);
                  setPicking(false);
                }}
              />
            ) : (
              <Button type="button" variant="ghost" size="sm" className="-ml-2" onClick={() => setPicking(true)}>
                <Plus className="size-4" /> Görev ekle
              </Button>
            )}
          </div>
          <Input placeholder="Not (isteğe bağlı)" value={note} onChange={(e) => setNote(e.target.value)} />
        </div>
      )}
      <DialogFooter>
        <Button variant="ghost" onClick={onClose}>
          Vazgeç
        </Button>
        <Button disabled={!!running || busy || (mode === "timed" && !validMin)} onClick={() => void start()}>
          Başlat
        </Button>
      </DialogFooter>
    </>
  );
}

function InterruptDialog({ onClose }: { onClose: () => void }) {
  const [reason, setReason] = useState<InterruptReason | "">("");
  const [note, setNote] = useState("");
  const save = async () => {
    await api.post("/api/focus/current/interrupt", { reason, note: note.trim() || undefined });
    onClose();
  };
  return (
    <>
      <DialogHeader>
        <DialogTitle>Kesinti</DialogTitle>
        <DialogDescription>Sayaç durur. Kesinti süresi çalışma süresine sayılmaz.</DialogDescription>
      </DialogHeader>
      <div className="space-y-3">
        <div className="grid grid-cols-2 gap-2">
          {(Object.keys(INTERRUPT_LABEL) as InterruptReason[]).map((r) => (
            <Button key={r} type="button" variant={reason === r ? "default" : "outline"} onClick={() => setReason(r)}>
              {INTERRUPT_LABEL[r]}
            </Button>
          ))}
        </div>
        <Input placeholder="Not (isteğe bağlı)" value={note} onChange={(e) => setNote(e.target.value)} />
      </div>
      <DialogFooter>
        <Button variant="ghost" onClick={onClose}>
          Vazgeç
        </Button>
        <Button disabled={!reason} onClick={() => void save()}>
          Sayacı durdur
        </Button>
      </DialogFooter>
    </>
  );
}

function SwitchDialog({ onClose }: { onClose: () => void }) {
  const { state } = useStore();
  const [session, setSession] = useState<FocusSession | null>(null);
  useEffect(() => {
    void api.get<FocusSession | null>("/api/focus/current").then(setSession);
  }, []);
  const live = state.me ? state.focus[state.me.id] : undefined;
  const ids = session ? sessionTaskIds(session) : [];
  const go = async (taskId: number | null) => {
    await api.post("/api/focus/current/switch", { taskId });
    onClose();
  };
  return (
    <>
      <DialogHeader>
        <DialogTitle>Göreve geç</DialogTitle>
        <DialogDescription>Süre bundan sonra seçtiğin göreve yazılır.</DialogDescription>
      </DialogHeader>
      <div className="space-y-3">
        {ids.length > 0 && (
          <div className="space-y-1">
            {ids.map((id) => (
              <button
                key={id}
                type="button"
                disabled={live?.taskId === id}
                onClick={() => void go(id)}
                className="flex w-full items-center justify-between rounded-md border px-3 py-2 text-left text-sm hover:bg-accent disabled:opacity-60"
              >
                <span className="truncate">{state.tasks[id]?.title ?? `#${id}`}</span>
                {live?.taskId === id && <span className="text-xs text-muted-foreground">şu an</span>}
              </button>
            ))}
          </div>
        )}
        {live?.taskId !== null && (
          <Button variant="outline" size="sm" onClick={() => void go(null)}>
            Görevsiz devam et
          </Button>
        )}
        <TaskPicker exclude={ids} onPick={(t: Task) => void go(t.id)} />
      </div>
    </>
  );
}

type Choice = FocusOutcome | "none";

function ReviewDialog({ onClose }: { onClose: () => void }) {
  const { state, patchTask } = useStore();
  const [session, setSession] = useState<FocusSession | null>(null);
  const [choices, setChoices] = useState<Record<number, Choice>>({});
  const [extraIds, setExtraIds] = useState<number[]>([]);
  const [picking, setPicking] = useState(false);
  const [note, setNote] = useState("");
  const [lostMin, setLostMin] = useState("");
  const [overtimeMin, setOvertimeMin] = useState("");
  const [cancelling, setCancelling] = useState(false);
  const [cancelReason, setCancelReason] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    void api.get<FocusSession | null>("/api/focus/current").then(setSession);
  }, []);

  if (!session) return <p className="p-2 text-sm text-muted-foreground">Yükleniyor…</p>;
  const ids = [...sessionTaskIds(session), ...extraIds.filter((x) => !sessionTaskIds(session).includes(x))];
  const results = ids.filter((id) => choices[id] && choices[id] !== "none").map((id) => ({ taskId: id, outcome: choices[id] as FocusOutcome }));
  const ready = note.trim().length > 0 || results.length > 0;
  const num = (s: string) => (s.trim() === "" ? 0 : Math.max(0, Math.min(600, Math.round(Number(s)) || 0)));

  const finish = async () => {
    setBusy(true);
    try {
      const done = await api.post<FocusSession>("/api/focus/current/finish", {
        note: note.trim(),
        results,
        lostMin: num(lostMin),
        overtimeMin: session.mode === "timed" ? num(overtimeMin) : 0,
      });
      for (const r of results) {
        const t = state.tasks[r.taskId];
        if (!t) continue;
        if (r.outcome === "done" && t.status !== "done") await patchTask(t.id, { status: "done" });
        if (r.outcome === "progress" && t.status === "todo") await patchTask(t.id, { status: "in_progress" });
      }
      toast.success(`Kaydedildi · ${durationLabel(done.workMs)} çalışma`);
      onClose();
    } finally {
      setBusy(false);
    }
  };

  const extend = async (minutes: number) => {
    await api.post("/api/focus/current/extend", { minutes });
    onClose();
  };

  const cancel = async () => {
    await api.post("/api/focus/current/cancel", { reason: cancelReason.trim() });
    toast("Oturum iptal edildi");
    onClose();
  };

  return (
    <>
      <DialogHeader>
        <DialogTitle>Bu blokta ne yaptın?</DialogTitle>
        <DialogDescription>
          {durationLabel(session.workMs)} çalıştın{session.interruptionMs >= 60_000 && ` · ${durationLabel(session.interruptionMs)} kesinti`}.
          Bitirmek için bir görev sonucu ya da kısa bir not gir.
        </DialogDescription>
      </DialogHeader>
      <div className="thin-scroll max-h-[55dvh] space-y-4 overflow-y-auto">
        {ids.length > 0 && (
          <div className="space-y-2">
            {ids.map((id) => (
              <div key={id} className="space-y-1.5 rounded-md border p-2.5">
                <p className="truncate text-sm font-medium">{state.tasks[id]?.title ?? `#${id}`}</p>
                <ToggleGroup
                  type="single"
                  size="sm"
                  variant="outline"
                  value={choices[id] ?? ""}
                  onValueChange={(v) => setChoices({ ...choices, [id]: (v || "none") as Choice })}
                >
                  <ToggleGroupItem value="done" className="data-[state=on]:bg-primary data-[state=on]:text-primary-foreground">{OUTCOME_LABEL.done}</ToggleGroupItem>
                  <ToggleGroupItem value="progress" className="data-[state=on]:bg-primary data-[state=on]:text-primary-foreground">{OUTCOME_LABEL.progress}</ToggleGroupItem>
                  <ToggleGroupItem value="none" className="data-[state=on]:bg-primary data-[state=on]:text-primary-foreground">Çalışmadım</ToggleGroupItem>
                </ToggleGroup>
              </div>
            ))}
          </div>
        )}
        {picking ? (
          <TaskPicker
            exclude={ids}
            onPick={(t) => {
              setExtraIds([...extraIds, t.id]);
              setChoices({ ...choices, [t.id]: "progress" });
              setPicking(false);
            }}
          />
        ) : (
          <Button type="button" variant="ghost" size="sm" className="-ml-2" onClick={() => setPicking(true)}>
            <Plus className="size-4" /> Çalıştığım bir görevi ekle
          </Button>
        )}
        <Textarea placeholder="Ne yaptın? (kısa not)" value={note} onChange={(e) => setNote(e.target.value)} rows={3} />
        <div className="grid gap-2 text-sm text-muted-foreground sm:grid-cols-2">
          <label className="flex items-center gap-2">
            <Input type="number" min={0} max={600} value={lostMin} onChange={(e) => setLostMin(e.target.value)} className="h-8 w-20" />
            dk kesinti oldu
          </label>
          {session.mode === "timed" && (
            <label className="flex items-center gap-2">
              <Input type="number" min={0} max={600} value={overtimeMin} onChange={(e) => setOvertimeMin(e.target.value)} className="h-8 w-20" />
              dk daha çalıştım
            </label>
          )}
        </div>
        {cancelling && (
          <div className="space-y-2 rounded-md border border-destructive/40 p-2.5">
            <Input autoFocus placeholder="İptal sebebi" value={cancelReason} onChange={(e) => setCancelReason(e.target.value)} />
            <div className="flex justify-end gap-2">
              <Button size="sm" variant="ghost" onClick={() => setCancelling(false)}>
                Vazgeç
              </Button>
              <Button size="sm" variant="destructive" disabled={!cancelReason.trim()} onClick={() => void cancel()}>
                Oturumu iptal et
              </Button>
            </div>
          </div>
        )}
      </div>
      <DialogFooter className="flex-wrap gap-2 sm:justify-between">
        {!cancelling ? (
          <Button variant="ghost" className="text-muted-foreground" onClick={() => setCancelling(true)}>
            İptal et
          </Button>
        ) : (
          <span />
        )}
        <div className="flex flex-wrap justify-end gap-2">
          {session.mode === "timed" &&
            EXTEND.map((m) => (
              <Button key={m} variant="outline" size="sm" onClick={() => void extend(m)}>
                +{m} dk
              </Button>
            ))}
          <Button disabled={!ready || busy} onClick={() => void finish()}>
            Kaydet ve bitir
          </Button>
        </div>
      </DialogFooter>
    </>
  );
}

type Open = { kind: "start"; req: StartRequest } | { kind: "interrupt" } | { kind: "review" } | { kind: "switch" } | null;

export function FocusHost() {
  const { state } = useStore();
  const [open, setOpen] = useState<Open>(null);
  const [dismissed, setDismissed] = useState<number | null>(null);
  const live = state.me ? state.focus[state.me.id] : undefined;

  useEffect(() => onFocusUi((r) => setOpen(r)), []);

  useEffect(() => {
    if (live?.phase === "review" && dismissed !== live.sessionId && open?.kind !== "review") setOpen({ kind: "review" });
  }, [live?.phase, live?.sessionId, dismissed, open?.kind]);

  useEffect(() => {
    if (open?.kind === "review" && live?.phase !== "review") setOpen(null);
    if ((open?.kind === "interrupt" || open?.kind === "switch") && live?.phase !== "work") setOpen(null);
  }, [live?.phase, open?.kind]);

  const close = () => {
    if (open?.kind === "review" && live) setDismissed(live.sessionId);
    setOpen(null);
  };

  return (
    <Dialog open={!!open} onOpenChange={(o) => !o && close()}>
      <DialogContent className="grid-cols-[minmax(0,1fr)] sm:max-w-md" onOpenAutoFocus={(e) => e.preventDefault()}>
        {open?.kind === "start" && <StartDialog req={open.req} onClose={() => setOpen(null)} />}
        {open?.kind === "interrupt" && <InterruptDialog onClose={() => setOpen(null)} />}
        {open?.kind === "switch" && <SwitchDialog onClose={() => setOpen(null)} />}
        {open?.kind === "review" && live && <ReviewDialog key={live.sessionId} onClose={() => setOpen(null)} />}
      </DialogContent>
    </Dialog>
  );
}
