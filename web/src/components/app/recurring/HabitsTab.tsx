// Good or bad habits tab of the Tekrarlayanlar page: the habits of one kind, my stats, quick log, add, edit and archive.
// See openwiki/habits.md.
import type { BadHabit, HabitKind, HabitStats } from "@shared/types.ts";
import { Archive, ArchiveRestore, Check, Flame, Plus, Sparkles, Trophy } from "lucide-react";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { api } from "@/lib/api";
import { useStore } from "@/lib/store";
import { cn } from "@/lib/utils";
import { HABIT_COLORS, HABIT_KIND } from "../calendar/HabitLogForm";
import { EmptyState } from "../common";
import { usePanel } from "../DetailPanel";
import { SpProp } from "../ItemFields";
import { WeekBars } from "../HabitBits";

function Stat({ label, value, className, title }: { label: string; value: React.ReactNode; className?: string; title?: string }) {
  return (
    <div title={title}>
      <p>{label}</p>
      <p className={cn("flex items-center gap-1 text-base font-semibold text-foreground", className)}>{value}</p>
    </div>
  );
}

function HabitRow({ habit, stats, onLogged }: { habit: BadHabit; stats: HabitStats | undefined; onLogged: () => void }) {
  const { state } = useStore();
  const panel = usePanel();
  const good = habit.kind === "good";
  const [busy, setBusy] = useState(false);

  /** Good habit: one tap logs today for me. Bad habit: the form opens (time and note help later). */
  const log = async () => {
    if (!good) return panel.open({ kind: "habit", draft: { habitId: habit.id, kind: habit.kind, date: state.today } });
    setBusy(true);
    try {
      await api.post("/api/habit-logs", { habitId: habit.id, date: state.today });
      toast.success(`${habit.name}: bugün kaydedildi.`);
      onLogged();
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className={cn("space-y-2 rounded-lg border p-3", habit.archived && "opacity-55")}>
      <div className="flex items-center gap-2">
        <input
          type="color"
          defaultValue={habit.color}
          onBlur={(e) => e.target.value !== habit.color && void api.patch(`/api/habits/${habit.id}`, { color: e.target.value })}
          className="size-7 shrink-0 cursor-pointer rounded border bg-transparent"
          aria-label="Renk"
        />
        <Input
          defaultValue={habit.name}
          className="h-8 border-transparent px-1.5 font-medium shadow-none hover:border-input focus-visible:border-input"
          onBlur={(e) => e.target.value.trim() && e.target.value !== habit.name && void api.patch(`/api/habits/${habit.id}`, { name: e.target.value })}
          aria-label="Ad"
        />
        {/* Default SP of a new log (the log form can change it). */}
        <span title="Yeni kayıtların varsayılan SP'si" className="shrink-0">
          <SpProp value={habit.sp} onChange={(sp) => void api.patch(`/api/habits/${habit.id}`, { sp })} />
        </span>
        {!habit.archived && (
          <Button
            size="sm"
            variant={good && stats?.loggedToday ? "secondary" : "outline"}
            className="h-8 shrink-0"
            disabled={busy || (good && stats?.loggedToday)}
            title={good && stats?.loggedToday ? "Bugün kaydedildi. Başka bir gün için takvimi kullan." : undefined}
            onClick={() => void log()}
          >
            {good ? <Check className="size-4" /> : <Plus className="size-4" />}
            {good ? (stats?.loggedToday ? "Bugün yapıldı" : "Bugün yaptım") : "Kaydet"}
          </Button>
        )}
        <Button
          variant="ghost"
          size="icon"
          className="size-8 shrink-0"
          onClick={() => void api.patch(`/api/habits/${habit.id}`, { archived: !habit.archived })}
          aria-label={habit.archived ? "Arşivden çıkar" : "Arşivle"}
          title={habit.archived ? "Arşivden çıkar" : "Arşivle"}
        >
          {habit.archived ? <ArchiveRestore className="size-4" /> : <Archive className="size-4" />}
        </Button>
      </div>
      {stats && (
        <div className="flex flex-wrap items-end gap-x-5 gap-y-2 pl-9 text-xs text-muted-foreground tabular-nums">
          {good ? (
            <>
              <Stat
                label="Seri"
                value={
                  <>
                    <Flame className="size-3.5" /> {stats.streak} g
                  </>
                }
                className={stats.streak ? "text-orange-500" : "text-muted-foreground"}
                title={stats.loggedToday ? "Bugün yapıldı" : "Bugün henüz yapılmadı"}
              />
              <Stat label="Bu hafta" value={stats.thisWeek} title={`Geçen hafta bu güne kadar: ${stats.lastWeekToDate}`} />
              <Stat label="30 gün" value={`${stats.activeDays30} g`} />
              <Stat
                label="Rekor"
                value={
                  <>
                    <Trophy className="size-3.5" /> {stats.longestStreak90} g
                  </>
                }
                title="Son 90 günde en uzun seri"
              />
            </>
          ) : (
            <>
              <Stat
                label="Temiz"
                value={
                  <>
                    <Sparkles className="size-3.5" /> {stats.cleanDays} g
                  </>
                }
                className="text-emerald-600"
                title={`Son 90 günde en uzun temiz seri: ${stats.longestClean90} gün`}
              />
              <Stat label="Bu hafta" value={stats.thisWeek} title={`Geçen hafta bu güne kadar: ${stats.lastWeekToDate}`} />
              <Stat label="30 gün" value={stats.last30} />
            </>
          )}
          <WeekBars h={stats} />
        </div>
      )}
    </div>
  );
}

export function HabitsTab({ kind }: { kind: HabitKind }) {
  const { state } = useStore();
  const v = state.versions;
  const K = HABIT_KIND[kind];
  const habits = state.habits.filter((h) => h.kind === kind).sort((a, b) => Number(a.archived) - Number(b.archived) || a.id - b.id);
  const [stats, setStats] = useState<HabitStats[]>([]);
  const [reload, setReload] = useState(0);
  const [name, setName] = useState("");
  const [color, setColor] = useState(HABIT_COLORS[kind][0]);
  const me = state.me?.id;

  useEffect(() => {
    if (me) void api.get<HabitStats[]>(`/api/habit-stats?userId=${me}`).then(setStats);
  }, [me, reload, v["habitLog.upsert"], v["habitLog.delete"], v["habit.changed"]]);

  const add = async (e: { preventDefault(): void }) => {
    e.preventDefault();
    if (!name.trim()) return;
    await api.post("/api/habits", { name, color, kind });
    setName("");
  };

  return (
    <div className="space-y-3">
      <p className="text-sm text-muted-foreground">
        {kind === "good"
          ? "Sık yapmak istediğin şeyler. Art arda yapılan günler seri olur. Sayılar senin kayıtların."
          : "Az yapmak istediğin şeyler. Kayıt yoksa temiz gün sayısı artar. Sayılar senin kayıtların."}{" "}
        Takvimde "Ekle → {K.label}" ile saatli kayıt da girebilirsin.
      </p>
      {habits.length === 0 ? (
        <EmptyState title={`Henüz ${K.label.toLocaleLowerCase("tr")} yok.`} />
      ) : (
        <div className="space-y-2">
          {habits.map((h) => (
            <HabitRow key={h.id} habit={h} stats={stats.find((s) => s.habitId === h.id)} onLogged={() => setReload((n) => n + 1)} />
          ))}
        </div>
      )}
      <form onSubmit={add} className="flex items-center gap-2 rounded-lg border border-dashed p-3">
        <input type="color" value={color} onChange={(e) => setColor(e.target.value)} className="size-7 shrink-0 rounded border bg-transparent" aria-label="Renk" />
        <Input value={name} onChange={(e) => setName(e.target.value)} placeholder={K.example} className="h-8" />
        <Button type="submit" size="sm" variant="secondary" disabled={!name.trim()}>
          <Plus className="size-4" /> Ekle
        </Button>
      </form>
    </div>
  );
}
