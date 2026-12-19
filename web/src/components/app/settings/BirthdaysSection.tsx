// Birthdays management screen content (rendered inside SettingsSlideOver).
// Only Name, Day, and Month are used.
import type { Birthday } from "@shared/types.ts";
import { CalendarDays, Pencil, Plus, Search, Trash2 } from "lucide-react";
import { useMemo, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { api } from "@/lib/api";
import { useStore } from "@/lib/store";
import { cn } from "@/lib/utils";
import { useConfirm } from "../ConfirmDialog";

export const MONTHS = [
  "Ocak",
  "Şubat",
  "Mart",
  "Nisan",
  "Mayıs",
  "Haziran",
  "Temmuz",
  "Ağustos",
  "Eylül",
  "Ekim",
  "Kasım",
  "Aralık",
];

/** Days until the next occurrence of (month, day) from `today` (YYYY-MM-DD). 0 = today. */
export function daysUntilBirthday(month: number, day: number, today: string): number {
  const y = Number(today.slice(0, 4));
  const now = Date.UTC(y, Number(today.slice(5, 7)) - 1, Number(today.slice(8, 10)));
  let next = Date.UTC(y, month - 1, day);
  if (next < now) next = Date.UTC(y + 1, month - 1, day);
  return Math.round((next - now) / 86_400_000);
}

export function birthdayDaysLabel(d: number): string {
  if (d === 0) return "Bugün! 🎉";
  if (d === 1) return "Yarın";
  return `${d} gün sonra`;
}

const MONTHS_SHORT = ["Oca", "Şub", "Mar", "Nis", "May", "Haz", "Tem", "Ağu", "Eyl", "Eki", "Kas", "Ara"];
const DAYS_IN_MONTH = [31, 29, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];

function DayMonthSelect({
  day,
  month,
  onDayChange,
  onMonthChange,
  triggerClass,
}: {
  day: string;
  month: string;
  onDayChange: (v: string) => void;
  onMonthChange: (v: string) => void;
  triggerClass?: string;
}) {
  const [open, setOpen] = useState(false);
  const m = Number(month) || 1;
  const d = Number(day) || 1;
  const maxDay = DAYS_IN_MONTH[m - 1] ?? 31;

  const pickMonth = (nextMonth: number) => {
    onMonthChange(String(nextMonth));
    const max = DAYS_IN_MONTH[nextMonth - 1] ?? 31;
    if (d > max) onDayChange(String(max));
  };

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button type="button" variant="outline" size="sm" className={cn("min-w-32 justify-start gap-1.5 font-normal tabular-nums", triggerClass)}>
          <CalendarDays className="size-3.5 text-muted-foreground" />
          <span>
            {d} {MONTHS[m - 1]}
          </span>
        </Button>
      </PopoverTrigger>
      <PopoverContent align="start" className="w-64 space-y-3 p-3">
        <div className="space-y-1.5">
          <p className="text-[11px] font-medium text-muted-foreground">Ay</p>
          <div className="grid grid-cols-4 gap-1">
            {MONTHS_SHORT.map((label, idx) => {
              const val = idx + 1;
              return (
                <button
                  key={label}
                  type="button"
                  onClick={() => pickMonth(val)}
                  className={cn(
                    "h-7 rounded-md text-xs transition-colors",
                    val === m ? "bg-primary font-medium text-primary-foreground" : "hover:bg-accent",
                  )}
                >
                  {label}
                </button>
              );
            })}
          </div>
        </div>
        <div className="space-y-1.5">
          <p className="text-[11px] font-medium text-muted-foreground">Gün</p>
          <div className="grid grid-cols-7 gap-1">
            {Array.from({ length: maxDay }, (_, i) => i + 1).map((val) => (
              <button
                key={val}
                type="button"
                onClick={() => {
                  onDayChange(String(val));
                  setOpen(false);
                }}
                className={cn(
                  "flex size-7 items-center justify-center rounded-md text-xs tabular-nums transition-colors",
                  val === d ? "bg-primary font-medium text-primary-foreground" : "hover:bg-accent",
                )}
              >
                {val}
              </button>
            ))}
          </div>
        </div>
      </PopoverContent>
    </Popover>
  );
}

function BirthdayRow({ b, until, onDelete }: { b: Birthday; until: number; onDelete: () => void }) {
  const [editing, setEditing] = useState(false);
  const [name, setName] = useState(b.name);
  const [day, setDay] = useState(String(b.day));
  const [month, setMonth] = useState(String(b.month));
  const [busy, setBusy] = useState(false);

  const save = async (e: { preventDefault(): void }) => {
    e.preventDefault();
    if (!name.trim() || busy) return;
    setBusy(true);
    try {
      await api.patch(`/api/birthdays/${b.id}`, {
        name: name.trim(),
        day: Number(day),
        month: Number(month),
      });
      setEditing(false);
    } finally {
      setBusy(false);
    }
  };

  if (editing) {
    return (
      <form onSubmit={save} className="flex flex-wrap items-center gap-2 bg-muted/30 p-3">
        <Input autoFocus value={name} onChange={(e) => setName(e.target.value)} placeholder="Kişi adı" className="h-8 min-w-36 flex-1 bg-background" />
        <DayMonthSelect day={day} month={month} onDayChange={setDay} onMonthChange={setMonth} triggerClass="bg-background" />
        <Button type="button" size="sm" variant="ghost" onClick={() => setEditing(false)}>
          Vazgeç
        </Button>
        <Button type="submit" size="sm" disabled={!name.trim() || busy}>
          Kaydet
        </Button>
      </form>
    );
  }

  return (
    <div className="flex items-center gap-2.5 px-3 py-2.5 text-sm">
      <div className="min-w-0 flex-1">
        <span className="font-medium">{b.name}</span>
        <span className="ml-2 text-xs text-muted-foreground">
          {b.day} {MONTHS[b.month - 1]}
        </span>
      </div>
      <span
        className={cn(
          "shrink-0 rounded-full px-2 py-0.5 text-[11px] tabular-nums",
          until === 0 ? "bg-pink-500/15 font-medium text-pink-600 dark:text-pink-400" : until <= 14 ? "bg-amber-500/15 text-amber-700 dark:text-amber-400" : "text-muted-foreground",
        )}
      >
        {birthdayDaysLabel(until)}
      </span>
      <Button type="button" variant="ghost" size="icon" className="size-7 shrink-0 text-muted-foreground" onClick={() => setEditing(true)} aria-label="Düzenle">
        <Pencil className="size-3.5" />
      </Button>
      <Button
        type="button"
        variant="ghost"
        size="icon"
        className="size-7 shrink-0 text-muted-foreground hover:text-destructive"
        onClick={onDelete}
        aria-label={`${b.name} doğum gününü sil`}
      >
        <Trash2 className="size-3.5" />
      </Button>
    </div>
  );
}

export function BirthdaysContent() {
  const { state } = useStore();
  const ask = useConfirm();
  const [q, setQ] = useState("");
  const [sort, setSort] = useState<"upcoming" | "month">("upcoming");
  const [name, setName] = useState("");
  const [day, setDay] = useState("1");
  const [month, setMonth] = useState("1");
  const [busy, setBusy] = useState(false);

  const today = state.today || new Date().toISOString().slice(0, 10);

  const withDays = useMemo(
    () => state.birthdays.map((b) => ({ b, until: daysUntilBirthday(b.month, b.day, today) })),
    [state.birthdays, today],
  );

  const filtered = useMemo(() => {
    const query = q.trim().toLocaleLowerCase("tr");
    const list = query
      ? withDays.filter(
          ({ b }) => b.name.toLocaleLowerCase("tr").includes(query) || MONTHS[b.month - 1].toLocaleLowerCase("tr").includes(query),
        )
      : withDays;
    return [...list].sort((a, b) =>
      sort === "upcoming"
        ? a.until - b.until || a.b.name.localeCompare(b.b.name, "tr")
        : a.b.month - b.b.month || a.b.day - b.b.day || a.b.name.localeCompare(b.b.name, "tr"),
    );
  }, [withDays, q, sort]);

  const add = async (e: { preventDefault(): void }) => {
    e.preventDefault();
    if (!name.trim() || busy) return;
    setBusy(true);
    try {
      await api.post("/api/birthdays", {
        name: name.trim(),
        day: Number(day),
        month: Number(month),
      });
      setName("");
    } finally {
      setBusy(false);
    }
  };

  const remove = async (id: number, personName: string) => {
    if (!(await ask({ title: `"${personName}" doğum günü silinsin mi?`, destructive: true, confirmText: "Sil" }))) return;
    await api.del(`/api/birthdays/${id}`);
  };

  return (
    <>
      <form onSubmit={add} className="space-y-2 rounded-lg border bg-card p-3.5">
        <p className="text-xs font-medium text-muted-foreground">Yeni doğum günü ekle</p>
        <div className="flex flex-wrap gap-2">
          <Input value={name} onChange={(e) => setName(e.target.value)} placeholder="Kişi adı (örn. Annem, Ali)" className="h-9 min-w-40 flex-1" />
          <DayMonthSelect day={day} month={month} onDayChange={setDay} onMonthChange={setMonth} triggerClass="h-9" />
          <Button type="submit" disabled={!name.trim() || busy}>
            <Plus className="size-4" /> Ekle
          </Button>
        </div>
      </form>

      {state.birthdays.length > 0 && (
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative min-w-48 flex-1">
            <Search className="pointer-events-none absolute top-2.5 left-2.5 size-4 text-muted-foreground" />
            <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="İsim veya ay ara…" className="h-9 pl-8" />
          </div>
          <div className="inline-flex rounded-lg bg-muted p-0.5 text-xs">
            <button
              type="button"
              onClick={() => setSort("upcoming")}
              className={cn("rounded-md px-2.5 py-1.5", sort === "upcoming" ? "bg-background font-medium shadow-sm" : "text-muted-foreground hover:text-foreground")}
            >
              Yaklaşanlar
            </button>
            <button
              type="button"
              onClick={() => setSort("month")}
              className={cn("rounded-md px-2.5 py-1.5", sort === "month" ? "bg-background font-medium shadow-sm" : "text-muted-foreground hover:text-foreground")}
            >
              Aylara göre
            </button>
          </div>
        </div>
      )}

      {state.birthdays.length === 0 ? (
        <p className="py-8 text-center text-sm text-muted-foreground">Henüz doğum günü eklenmedi.</p>
      ) : filtered.length === 0 ? (
        <p className="py-8 text-center text-sm text-muted-foreground">Aramayla eşleşen kayıt yok.</p>
      ) : (
        <div className="divide-y rounded-lg border bg-card">
          {filtered.map(({ b, until }) => (
            <BirthdayRow key={b.id} b={b} until={until} onDelete={() => void remove(b.id, b.name)} />
          ))}
        </div>
      )}
    </>
  );
}
