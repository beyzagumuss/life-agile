// One date and time picker for every calendar item (task, task part, event). See openwiki/calendar.md.
// Rules (same as the server, cleanSpan in server/src/domain/blocks.ts):
// - no time, one day: "some time that day" (all-day row);
// - no time, several days: a bar across the days;
// - times: from start day + time to end day + time; on one day an end before the start means the next day.
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { addDays, fmt, shortDate } from "@/lib/dates";
import { DatePicker } from "./DatePicker";
import { TimePicker } from "./TimePicker";

export interface When {
  date: string | null;
  endDate: string | null;
  startTime: string | null;
  endTime: string | null;
}

/** Short text: "4 Ara Cum", "4 Ara Cum 19:00–20:00", "4 Ara Cum 19:00 → 5 Ara Cts 23:30", "4 Ara – 6 Ara". */
export function whenLabel(w: When): string | null {
  if (!w.date) return null;
  const multi = !!w.endDate && w.endDate > w.date;
  if (!w.startTime) return multi ? `${shortDate(w.date)} – ${shortDate(w.endDate!)}` : `${fmt(w.date, "d MMM EEE")} · gün içinde`;
  if (multi) {
    // An overnight item on the next day reads better as one range ("21:00–01:00 (ertesi gün)").
    if (w.endDate === addDays(w.date, 1) && w.endTime && w.endTime <= w.startTime)
      return `${fmt(w.date, "d MMM EEE")} ${w.startTime}–${w.endTime} (ertesi gün)`;
    return `${fmt(w.date, "d MMM EEE")} ${w.startTime} → ${fmt(w.endDate!, "d MMM EEE")}${w.endTime ? ` ${w.endTime}` : ""}`;
  }
  return `${fmt(w.date, "d MMM EEE")} ${w.startTime}${w.endTime ? `–${w.endTime}` : ""}`;
}

/**
 * Fields: "Saat" switch, "Başlangıç" (day + time) and "Bitiş" (day + time), and a "Tüm günü kapla" shortcut.
 * `clearable`: the item may have no day (a task not on the calendar). `oneDay`: no end day (e.g. a repeating event).
 */
export function WhenFields({
  value,
  onChange,
  clearable = false,
  oneDay = false,
  dateDisabled = false,
}: {
  value: When;
  onChange: (patch: Partial<When>) => void;
  clearable?: boolean;
  oneDay?: boolean;
  dateDisabled?: boolean;
}) {
  const { date, startTime, endTime } = value;
  const endDate = value.endDate && date && value.endDate > date ? value.endDate : null;
  const timed = !!startTime;
  const overnight = timed && !endDate && !!endTime && endTime <= startTime!;
  const setDate = (d: string | null) => {
    if (!d) return onChange({ date: null, endDate: null, startTime: null, endTime: null });
    // Moving the start keeps the length of a multi-day item.
    const len = endDate && date ? (Date.parse(endDate) - Date.parse(date)) / 86_400_000 : 0;
    onChange({ date: d, endDate: len > 0 ? addDays(d, len) : null });
  };
  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between gap-2">
        <label className="flex items-center gap-2 text-sm">
          <Switch
            checked={timed}
            disabled={!date}
            onCheckedChange={(on) => onChange(on ? { startTime: "09:00", endTime: "10:00" } : { startTime: null, endTime: null })}
          />
          Saat
        </label>
        <button
          type="button"
          disabled={!date}
          className="text-xs text-muted-foreground underline-offset-2 hover:text-foreground hover:underline disabled:opacity-50"
          onClick={() => onChange({ startTime: "00:00", endTime: "23:59" })}
          title="Günün tamamını kaplar (takvimde bant olarak)"
        >
          Tüm günü kapla
        </button>
      </div>
      <div className="space-y-1.5">
        <Label className="text-xs text-muted-foreground">Başlangıç</Label>
        <div className="flex gap-2">
          <DatePicker className="min-w-0 flex-1" clearable={clearable} placeholder="Gün yok" disabled={dateDisabled} value={date} onChange={setDate} />
          {timed && <TimePicker className="w-28" clearable={false} value={startTime} onChange={(t) => t && onChange({ startTime: t })} />}
        </div>
      </div>
      {date && (
        <div className="space-y-1.5">
          <Label className="text-xs text-muted-foreground">Bitiş</Label>
          <div className="flex gap-2">
            {oneDay ? (
              <span className="flex flex-1 items-center text-xs text-muted-foreground">Aynı gün</span>
            ) : (
              <DatePicker
                className="min-w-0 flex-1"
                value={endDate ?? date}
                onChange={(d) => d && onChange({ endDate: d > date ? d : null })}
              />
            )}
            {timed && <TimePicker className="w-32" value={endTime} near={startTime} onChange={(t) => onChange({ endTime: t })} />}
          </div>
        </div>
      )}
      <p className="text-xs text-muted-foreground">
        {!date
          ? "Takvimde yok."
          : overnight
            ? `Bitiş saati başlangıçtan önce: ertesi gün ${endTime}'de biter.`
            : !timed
              ? endDate
                ? "Saatsiz, birden çok gün: günlerin üstünde bir şerit."
                : "Saatsiz: o gün içinde yapılır (takvimde üstteki gün satırında)."
              : "Saatli: takvimde saatine göre görünür; 8 saatten uzunsa arka plan bandı olur."}
      </p>
    </div>
  );
}
