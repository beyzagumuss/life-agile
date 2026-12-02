// Create / edit a general calendar event (optionally repeating).
import type { CalendarEvent, EventKind, MarkStatus, RecurringFreq } from "@shared/types.ts";
import { CalendarDays, Repeat, Trash2 } from "lucide-react";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { PanelDescription as DialogDescription, PanelFooter as DialogFooter, PanelHeader as DialogHeader, PanelTitle as DialogTitle } from "../DetailPanel";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { api } from "@/lib/api";
import { fmt, shortDate } from "@/lib/dates";
import { useStore } from "@/lib/store";
import { WEEKDAY_SHORT } from "@/lib/strings";
import { cn } from "@/lib/utils";
import { EVENT_KINDS, EVENT_STATUS_LABEL } from "./eventMeta";
import { useConfirm } from "../ConfirmDialog";
import { DatePicker } from "../DatePicker";
import { TimePicker } from "../TimePicker";
import { Choice, Muted, PopoverValue, taskFields } from "../TaskView";

export interface EventDraft {
  id?: number;
  ruleId?: number | null;
  title?: string;
  note?: string;
  kind?: EventKind;
  date: string;
  endDate?: string | null;
  startTime?: string | null;
  endTime?: string | null;
  attendeeIds?: number[];
  status?: MarkStatus;
}

type Repeat = "none" | RecurringFreq;
const REPEAT_LABEL: Record<Repeat, string> = { none: "Tekrar yok", daily: "Her gün", weekdays: "Hafta içi", weekly: "Seçili günler" };

function Chip({ active, onClick, children }: { active: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={cn(
        "flex items-center gap-1.5 rounded-md border px-2.5 py-1.5 text-sm",
        active ? "border-primary bg-primary text-primary-foreground" : "hover:bg-accent",
      )}
    >
      {children}
    </button>
  );
}

export function EventForm({ draft, onClose }: { draft: EventDraft; onClose: () => void }) {
  const { state } = useStore();
  const ask = useConfirm();
  const [d, setD] = useState({
    title: draft.title ?? "",
    note: draft.note ?? "",
    kind: draft.kind ?? ("meet" as EventKind),
    date: draft.date,
    endDate: draft.endDate ?? null,
    startTime: draft.startTime ?? null,
    endTime: draft.endTime ?? null,
    attendeeIds: draft.attendeeIds ?? (state.me ? [state.me.id] : []),
    status: draft.status ?? ("planned" as MarkStatus),
  });
  const [repeat, setRepeat] = useState<Repeat>("none");
  const [mask, setMask] = useState(0);
  const [wholeSeries, setWholeSeries] = useState(false);
  const set = (p: Partial<typeof d>) => setD((x) => ({ ...x, ...p }));
  const editing = !!draft.id;
  const valid = d.title.trim() && d.attendeeIds.length > 0 && (repeat !== "weekly" || mask > 0);

  const save = async (e: { preventDefault(): void }) => {
    e.preventDefault();
    if (!valid) return;
    const fields = {
      title: d.title,
      note: d.note,
      kind: d.kind,
      startTime: d.startTime,
      endTime: d.startTime ? d.endTime : null,
      attendeeIds: d.attendeeIds,
    };
    // A later end day makes it a multi-day event (with or without times).
    const endDate = d.endDate && d.endDate > d.date ? d.endDate : null;
    if (!editing) {
      await api.post("/api/calendar-events", {
        ...fields,
        date: d.date,
        endDate: repeat === "none" ? endDate : null,
        ...(repeat !== "none" ? { repeat: { freq: repeat, weekdaysMask: mask } } : {}),
      });
    } else if (wholeSeries && draft.ruleId) {
      await api.patch(`/api/event-rules/${draft.ruleId}`, fields);
      await api.patch(`/api/calendar-events/${draft.id}`, { status: d.status });
    } else {
      await api.patch(`/api/calendar-events/${draft.id}`, {
        ...fields,
        date: d.date,
        status: d.status,
        ...(draft.ruleId ? {} : { endDate }),
      });
    }
    onClose();
  };

  const remove = async () => {
    const ok = await ask(
      draft.ruleId
        ? { title: "Bu tekrar silinsin mi?", description: "Seri devam eder. Bu gün 'Gerçekleşmedi' olarak kalır." }
        : { title: "Etkinlik silinsin mi?" },
    );
    if (!ok) return;
    await api.del(`/api/calendar-events/${draft.id}`);
    onClose();
  };
  const removeSeries = async () => {
    const ok = await ask({
      title: "Tüm seri silinsin mi?",
      description: "Geçmiş tekrarlar kalır. Gelecekteki planlı tekrarlar silinir.",
      confirmText: "Seriyi sil",
    });
    if (!ok) return;
    await api.del(`/api/event-rules/${draft.ruleId}`);
    onClose();
  };

  const people = taskFields(
    { assigneeIds: d.attendeeIds, status: "todo", sp: null, categoryId: null, priority: 0, dueDate: null },
    (p) => p.assigneeIds && set({ attendeeIds: p.assigneeIds }),
    state,
  ).owner;
  const kind = EVENT_KINDS.find((k) => k.kind === d.kind) ?? EVENT_KINDS[0];
  const multi = !!d.endDate && d.endDate > d.date;
  const overnight = !multi && !!d.startTime && !!d.endTime && d.endTime <= d.startTime;
  const when = multi
    ? d.startTime
      ? `${fmt(d.date, "d MMM EEE")} ${d.startTime} → ${fmt(d.endDate!, "d MMM EEE")}${d.endTime ? ` ${d.endTime}` : ""}`
      : `${shortDate(d.date)} – ${shortDate(d.endDate!)}`
    : `${fmt(d.date, "d MMM, EEE")}${d.startTime ? ` ${d.startTime}${d.endTime ? `–${d.endTime}${overnight ? " (ertesi gün)" : ""}` : ""}` : " · tüm gün"}`;
  const canSpan = repeat === "none" && !draft.ruleId;
  const repeatText =
    repeat === "none"
      ? null
      : repeat === "weekly"
        ? WEEKDAY_SHORT.filter((_, i) => mask & (1 << i)).join(", ") || "gün seçin"
        : REPEAT_LABEL[repeat];

  return (
    <form onSubmit={save}>
      <DialogHeader className="space-y-1 border-b p-4 pr-12">
        <DialogTitle className="sr-only">{editing ? "Etkinlik" : "Yeni etkinlik"}</DialogTitle>
        <DialogDescription className="sr-only">Etkinlikler sprintten bağımsızdır, SP'ye sayılmaz.</DialogDescription>
        <input
          autoFocus={!editing}
          placeholder="Etkinlik adı (örn. Arkadaşlarla yemek)"
          value={d.title}
          onChange={(e) => set({ title: e.target.value })}
          className="-mx-2 w-[calc(100%+1rem)] rounded-md bg-transparent px-2 py-1 text-lg font-semibold outline-none placeholder:text-muted-foreground/60 focus:bg-accent/40"
        />
        <div className="-ml-1 flex flex-wrap items-center text-sm text-muted-foreground">
          <Choice
            look="inline"
            value={d.kind}
            options={EVENT_KINDS.map((k) => ({ key: k.kind, value: k.kind, label: (<><k.icon className="size-3.5" style={{ color: k.color }} /> {k.label}</>) }))}
            onSelect={(k) => set({ kind: k })}
            display={<><kind.icon className="size-3.5" style={{ color: kind.color }} /> {kind.label}</>}
          />
          <span className="px-0.5">·</span>
          {people("inline")}
          {editing && (
            <>
              <span className="px-0.5">·</span>
              <Choice
                look="inline"
                value={d.status}
                options={(["planned", "done", "missed"] as MarkStatus[]).map((st) => ({ key: st, value: st, label: <>{EVENT_STATUS_LABEL[st]}</> }))}
                onSelect={(st) => set({ status: st })}
                display={
                  <span className={cn(d.status === "done" && "text-emerald-600 dark:text-emerald-400", d.status === "missed" && "text-red-600 dark:text-red-400")}>
                    {EVENT_STATUS_LABEL[d.status]}
                  </span>
                }
              />
            </>
          )}
        </div>
      </DialogHeader>
      <div className="space-y-4 p-4">
        <div className="flex flex-wrap gap-1.5">
          <PopoverValue
            look="pill"
            width="w-80"
            display={
              <>
                <CalendarDays className="size-3.5 text-muted-foreground" />
                {when}
              </>
            }
          >
            {() => (
              <div className="space-y-3">
                <label className="flex items-center justify-between text-sm">
                  Tüm gün
                  <Switch
                    checked={!d.startTime}
                    onCheckedChange={(on) => set(on ? { startTime: null, endTime: null } : { startTime: "19:00", endTime: multi ? "23:00" : "20:00" })}
                  />
                </label>
                <div className="space-y-1.5">
                  <Label className="text-xs text-muted-foreground">Başlangıç</Label>
                  <div className="flex gap-2">
                    <DatePicker
                      className="min-w-0 flex-1"
                      value={d.date}
                      disabled={wholeSeries}
                      onChange={(date) => date && set({ date, endDate: d.endDate && d.endDate > date ? d.endDate : null })}
                    />
                    {d.startTime && (
                      <TimePicker className="w-28" clearable={false} value={d.startTime} onChange={(startTime) => startTime && set({ startTime })} />
                    )}
                  </div>
                </div>
                <div className="space-y-1.5">
                  <Label className="text-xs text-muted-foreground">Bitiş</Label>
                  <div className="flex gap-2">
                    {canSpan ? (
                      <DatePicker
                        className="min-w-0 flex-1"
                        value={d.endDate && d.endDate > d.date ? d.endDate : d.date}
                        onChange={(endDate) => endDate && set({ endDate: endDate > d.date ? endDate : null })}
                      />
                    ) : (
                      <span className="flex flex-1 items-center text-xs text-muted-foreground">Aynı gün</span>
                    )}
                    {d.startTime && <TimePicker className="w-28" value={d.endTime} near={d.startTime} onChange={(endTime) => set({ endTime })} />}
                  </div>
                  {overnight && <p className="text-xs text-muted-foreground">Bitiş saati başlangıçtan önce: ertesi gün {d.endTime}'de biter.</p>}
                </div>
              </div>
            )}
          </PopoverValue>
          {!editing && (
            <PopoverValue
              look="pill"
              width="w-72"
              display={
                <>
                  <Repeat className="size-3.5 text-muted-foreground" />
                  {repeatText ?? <Muted>Tekrar yok</Muted>}
                </>
              }
            >
              {() => (
                <div className="space-y-2">
                  <div className="flex flex-wrap gap-1.5">
                    {(Object.keys(REPEAT_LABEL) as Repeat[]).map((r) => (
                      <Chip key={r} active={repeat === r} onClick={() => setRepeat(r)}>
                        {REPEAT_LABEL[r]}
                      </Chip>
                    ))}
                  </div>
                  {repeat === "weekly" && (
                    <div className="grid grid-cols-7 gap-1">
                      {WEEKDAY_SHORT.map((w, i) => (
                        <button
                          key={w}
                          type="button"
                          onClick={() => setMask(mask ^ (1 << i))}
                          className={cn("rounded-md border py-1.5 text-xs", mask & (1 << i) ? "border-primary bg-primary text-primary-foreground" : "hover:bg-accent")}
                        >
                          {w}
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </PopoverValue>
          )}
          {editing && draft.ruleId && (
            <button
              type="button"
              onClick={() => setWholeSeries(!wholeSeries)}
              aria-pressed={wholeSeries}
              className={cn(
                "inline-flex h-7 items-center gap-1.5 rounded-full border px-2.5 text-xs",
                wholeSeries ? "border-primary bg-primary text-primary-foreground" : "hover:bg-accent",
              )}
            >
              <Repeat className="size-3.5" /> {wholeSeries ? "Tüm seriye uygulanacak" : "Sadece bu tekrar"}
            </button>
          )}
        </div>
        <Textarea
          placeholder="Not ekle…"
          rows={2}
          value={d.note}
          onChange={(e) => set({ note: e.target.value })}
          className="resize-none border-dashed shadow-none"
        />
      </div>
      <DialogFooter className="flex-row flex-wrap justify-between gap-2 border-t p-4 sm:justify-between">
        <div className="flex gap-1">
          {editing && (
            <Button type="button" variant="ghost" className="text-destructive" onClick={remove}>
              <Trash2 className="size-4" /> Sil
            </Button>
          )}
          {editing && draft.ruleId && (
            <Button type="button" variant="ghost" className="text-destructive" onClick={removeSeries}>
              Seriyi sil
            </Button>
          )}
        </div>
        <div className="flex gap-2">
          <Button type="button" variant="ghost" onClick={onClose}>
            Vazgeç
          </Button>
          <Button type="submit" disabled={!valid}>
            {editing ? "Kaydet" : "Oluştur"}
          </Button>
        </div>
      </DialogFooter>
    </form>
  );
}

export function eventToDraft(e: CalendarEvent): EventDraft {
  return { ...e };
}
