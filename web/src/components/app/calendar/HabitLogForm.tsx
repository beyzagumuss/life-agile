// Create / edit a habit log. A bad habit log is a fact; a good habit log can be planned, then done or missed.
// See openwiki/habits.md.
import type { BadHabit, HabitKind, HabitLog, MarkStatus } from "@shared/types.ts";
import { CircleCheck, Plus, Trash2, TriangleAlert } from "lucide-react";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { PanelDescription as DialogDescription, PanelFooter as DialogFooter, PanelHeader as DialogHeader, PanelTitle as DialogTitle } from "../DetailPanel";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { api } from "@/lib/api";
import { useStore } from "@/lib/store";
import { cn } from "@/lib/utils";
import { UserAvatar } from "../common";
import { useConfirm } from "../ConfirmDialog";
import { DatePicker } from "../DatePicker";
import { TimePicker } from "../TimePicker";

export interface HabitLogDraft {
  id?: number;
  habitId?: number;
  /** Kind for a new log; an existing log takes the kind of its habit. Default "bad". */
  kind?: HabitKind;
  userId?: number;
  date: string;
  startTime?: string | null;
  endTime?: string | null;
  note?: string;
  status?: MarkStatus;
}

export const HABIT_COLORS: Record<HabitKind, string[]> = {
  bad: ["#ef4444", "#f97316", "#a855f7", "#64748b", "#0ea5e9", "#84cc16"],
  good: ["#10b981", "#0ea5e9", "#6366f1", "#f59e0b", "#14b8a6", "#84cc16"],
};

/** Texts and icon of each habit kind. */
export const HABIT_KIND = {
  bad: {
    label: "Kötü alışkanlık",
    icon: TriangleAlert,
    iconClass: "text-red-500",
    hint: "Olan bir şeyi kaydedin. Dashboard haftalık sayıyı ve temiz gün serisini gösterir.",
    example: "Örnek: Sigara, gece atıştırma, fazla ekran",
    note: "Ne tetikledi? (isteğe bağlı)",
  },
  good: {
    label: "İyi alışkanlık",
    icon: CircleCheck,
    iconClass: "text-emerald-600",
    hint: "Yaptığınız bir şeyi kaydedin. Dashboard haftalık sayıyı ve gün serisini gösterir.",
    example: "Örnek: Kitap okuma, yürüyüş, meditasyon",
    note: "Nasıl geçti? (isteğe bağlı)",
  },
} as const;

/** Small form to add a shared habit of one kind. */
function NewHabit({ kind, onCreated, onCancel }: { kind: HabitKind; onCreated: (h: BadHabit) => void; onCancel?: () => void }) {
  const [name, setName] = useState("");
  const [color, setColor] = useState(HABIT_COLORS[kind][0]);
  const create = async () => {
    if (!name.trim()) return;
    onCreated(await api.post<BadHabit>("/api/habits", { name, color, kind }));
  };
  return (
    <div className="space-y-2 rounded-lg border p-2.5">
      <Input
        autoFocus
        placeholder={HABIT_KIND[kind].example}
        value={name}
        onChange={(e) => setName(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter") {
            e.preventDefault();
            void create();
          }
        }}
      />
      <div className="flex items-center gap-1.5">
        {HABIT_COLORS[kind].map((c) => (
          <button
            key={c}
            type="button"
            onClick={() => setColor(c)}
            className={cn("size-6 rounded-md ring-offset-2 ring-offset-background", color === c && "ring-2 ring-foreground")}
            style={{ backgroundColor: c }}
            aria-label={c}
          />
        ))}
        <div className="ml-auto flex gap-1">
          {onCancel && (
            <Button type="button" size="sm" variant="ghost" onClick={onCancel}>
              Vazgeç
            </Button>
          )}
          <Button type="button" size="sm" disabled={!name.trim()} onClick={() => void create()}>
            Ekle
          </Button>
        </div>
      </div>
    </div>
  );
}

export function HabitLogForm({ draft, onClose }: { draft: HabitLogDraft; onClose: () => void }) {
  const { state } = useStore();
  const ask = useConfirm();
  const me = state.me?.id;
  const kind: HabitKind = state.habits.find((h) => h.id === draft.habitId)?.kind ?? draft.kind ?? "bad";
  const K = HABIT_KIND[kind];
  const active = state.habits.filter((h) => h.kind === kind && (!h.archived || h.id === draft.habitId));
  const [d, setD] = useState({
    habitId: draft.habitId ?? (active.length === 1 ? active[0].id : null),
    userId: draft.userId ?? me ?? null,
    date: draft.date,
    startTime: draft.startTime ?? null,
    endTime: draft.endTime ?? null,
    note: draft.note ?? "",
    status: draft.status ?? ("done" as MarkStatus),
  });
  const [adding, setAdding] = useState(active.length === 0);
  const [busy, setBusy] = useState(false);
  const set = (p: Partial<typeof d>) => setD((x) => ({ ...x, ...p }));
  const editing = !!draft.id;


  const save = async (e: { preventDefault(): void }) => {
    e.preventDefault();
    if (!d.habitId || !d.userId || busy) return;
    setBusy(true);
    try {
      const body = { habitId: d.habitId, userId: d.userId, date: d.date, startTime: d.startTime, endTime: d.startTime ? d.endTime : null, note: d.note, ...(kind === "good" ? { status: d.status } : {}) };
      if (editing) await api.patch<HabitLog>(`/api/habit-logs/${draft.id}`, body);
      else await api.post<HabitLog>("/api/habit-logs", body);
      onClose();
    } finally {
      setBusy(false);
    }
  };

  const remove = async () => {
    if (!(await ask({ title: "Kayıt silinsin mi?", destructive: true, confirmText: "Sil" }))) return;
    await api.del(`/api/habit-logs/${draft.id}`);
    onClose();
  };

  return (
    <form onSubmit={save}>
      <DialogHeader className="border-b p-4">
        <DialogTitle className="flex items-center gap-2">
          <K.icon className={cn("size-4", K.iconClass)} /> {editing ? `${K.label} kaydı` : `${K.label} ekle`}
        </DialogTitle>
        <DialogDescription>{K.hint}</DialogDescription>
      </DialogHeader>
      <div className="space-y-4 p-4">
        <div className="space-y-2">
          <Label>Alışkanlık</Label>
          <div className="flex flex-wrap gap-1.5">
                {active.map((h) => (
                  <button
                    key={h.id}
                    type="button"
                    onClick={() => set({ habitId: h.id })}
                    className={cn(
                      "flex items-center gap-1.5 rounded-md border px-2.5 py-1.5 text-sm",
                      d.habitId === h.id ? "border-foreground bg-accent font-medium" : "hover:bg-accent",
                    )}
                  >
                    <span className="size-2 rounded-full" style={{ backgroundColor: h.color }} />
                    {h.name}
                  </button>
                ))}
          </div>
          {adding ? (
            <NewHabit
              kind={kind}
              onCancel={active.length ? () => setAdding(false) : undefined}
              onCreated={(h) => {
                set({ habitId: h.id });
                setAdding(false);
              }}
            />
          ) : (
            <Button type="button" variant="ghost" size="sm" className="h-7 px-2 text-xs" onClick={() => setAdding(true)}>
              <Plus className="size-3.5" /> Yeni alışkanlık
            </Button>
          )}
        </div>
        <div className="space-y-1.5">
          <Label>Kim</Label>
          <div className="flex flex-wrap gap-1.5">
            {state.users.map((u) => (
              <button
                key={u.id}
                type="button"
                onClick={() => set({ userId: u.id })}
                className={cn(
                  "flex items-center gap-1.5 rounded-md border px-2.5 py-1.5 text-sm",
                  d.userId === u.id ? "border-foreground bg-accent font-medium" : "hover:bg-accent",
                )}
              >
                <UserAvatar user={u} className="size-5" /> {u.name}
              </button>
            ))}
          </div>
        </div>
        <div className="space-y-1.5">
          <Label>Gün</Label>
          <DatePicker value={d.date} onChange={(date) => date && set({ date })} />
        </div>
        <div className="space-y-1.5">
          <Label>Saat (isteğe bağlı)</Label>
          <div className="grid grid-cols-[1fr_auto_1fr] items-center gap-1.5">
            <TimePicker
              className="w-full"
              value={d.startTime}
              onChange={(startTime) => set({ startTime, endTime: startTime ? d.endTime : null })}
              placeholder="Başlangıç"
            />
            <span className="text-muted-foreground">–</span>
            <TimePicker className="w-full" value={d.endTime} near={d.startTime} disabled={!d.startTime} onChange={(endTime) => set({ endTime })} placeholder="Bitiş" />
          </div>
        </div>
        {kind === "good" && (
          <div className="space-y-1.5">
            <Label>Durum</Label>
            <div className="flex flex-wrap gap-1.5">
              {(
                [
                  ["planned", "Planlı"],
                  ["done", "Yapıldı"],
                  ["missed", "Yapılmadı"],
                ] as const
              ).map(([s, label]) => (
                <button
                  key={s}
                  type="button"
                  onClick={() => set({ status: s })}
                  className={cn(
                    "rounded-md border px-2.5 py-1.5 text-sm",
                    d.status === s ? "border-foreground bg-accent font-medium" : "hover:bg-accent",
                  )}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>
        )}
        <div className="space-y-1.5">
          <Label htmlFor="habit-note">Not</Label>
          <Textarea id="habit-note" rows={2} value={d.note} onChange={(e) => set({ note: e.target.value })} placeholder={K.note} />
        </div>
      </div>
      <DialogFooter className="flex-row border-t p-4">
        {editing && (
          <Button type="button" variant="ghost" size="icon" className="mr-auto" onClick={() => void remove()} aria-label="Sil">
            <Trash2 className="size-4" />
          </Button>
        )}
        <Button type="button" variant="ghost" onClick={onClose}>
          Vazgeç
        </Button>
        <Button type="submit" disabled={!d.habitId || !d.userId || busy}>
          Kaydet
        </Button>
      </DialogFooter>
    </form>
  );
}
