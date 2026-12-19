// Shared property editors of tasks, events and habit logs: Zaman, SP, Kişiler, Durum, Son tarih. Every form uses these,
// so the same field looks and works the same everywhere (openwiki/calendar.md "Shared form fields").
import type { MarkStatus } from "@shared/types.ts";
import { CalendarClock, CalendarDays, Check, X } from "lucide-react";
import { fmt } from "@/lib/dates";
import { useStore } from "@/lib/store";
import { cn } from "@/lib/utils";
import { fmtSp, SpPicker, UserAvatar } from "./common";
import { Choice, Muted, PopoverValue } from "./TaskView";
import { DayFields, TimeRangeFields, whenLabel, WhenFields, type When } from "./When";

type Look = "pill" | "inline";

/** Zaman: day and time of an item (ruler picker). */
export function WhenProp({
  value,
  onChange,
  clearable,
  oneDay,
  dateDisabled,
  look = "pill",
  empty = "Takvimde yok",
}: {
  value: When;
  onChange: (patch: Partial<When>) => void;
  clearable?: boolean;
  oneDay?: boolean;
  dateDisabled?: boolean;
  look?: Look;
  empty?: string;
}) {
  return (
    <PopoverValue
      look={look}
      width="w-[22rem] max-w-[calc(100vw-2rem)]"
      display={
        <>
          <CalendarDays className="size-3.5 text-muted-foreground" />
          {whenLabel(value) ?? <Muted>{empty}</Muted>}
        </>
      }
    >
      {() => <WhenFields value={value} onChange={onChange} clearable={clearable} oneDay={oneDay} dateDisabled={dateDisabled} />}
    </PopoverValue>
  );
}

/** Saat: a time range of one day without a date (repeating rule). */
export function TimeProp({
  startTime,
  endTime,
  onChange,
  look = "pill",
}: {
  startTime: string | null;
  endTime: string | null;
  onChange: (startTime: string | null, endTime: string | null) => void;
  look?: Look;
}) {
  return (
    <PopoverValue
      look={look}
      width="w-[22rem] max-w-[calc(100vw-2rem)]"
      display={
        <>
          <CalendarDays className="size-3.5 text-muted-foreground" />
          {startTime ? `${startTime}${endTime ? `–${endTime}` : ""}` : <Muted>Saat yok · tüm gün</Muted>}
        </>
      }
    >
      {() => <TimeRangeFields startTime={startTime} endTime={endTime} onChange={onChange} />}
    </PopoverValue>
  );
}

/** Son tarih: one day without a time. */
export function DueProp({ value, onChange, overdue, look = "pill" }: { value: string | null; onChange: (d: string | null) => void; overdue?: boolean; look?: Look }) {
  return (
    <PopoverValue
      look={look}
      width="w-auto"
      display={
        <>
          <CalendarClock className="size-3.5 text-muted-foreground" />
          {value ? <span className={cn(overdue && "text-red-500")}>{fmt(value, "d MMM, EEE")}</span> : <Muted>Son tarih yok</Muted>}
        </>
      }
    >
      {(close) => (
        <DayFields
          value={value}
          onChange={(d) => {
            onChange(d);
            close();
          }}
        />
      )}
    </PopoverValue>
  );
}

/** SP: story points (tasks, events, habit logs). */
export function SpProp({ value, onChange, look = "pill" }: { value: number | null; onChange: (sp: number | null) => void; look?: Look }) {
  return (
    <PopoverValue look={look} width="w-auto" display={value == null ? <Muted>Eforsuz</Muted> : `${fmtSp(value)} Efor`}>
      {(close) => (
        <SpPicker
          size="sm"
          value={value}
          onChange={(sp) => {
            onChange(sp);
            close();
          }}
        />
      )}
    </PopoverValue>
  );
}

/** Kişiler: one person, or everyone ("Ortak"). `single`: one person only (who did a habit). */
export function PeopleProp({ ids, onChange, single, look = "pill" }: { ids: number[]; onChange: (ids: number[]) => void; single?: boolean; look?: Look }) {
  const { state } = useStore();
  const users = state.users;
  const owners = ids.map((id) => users.find((u) => u.id === id)).filter((u) => !!u);
  const options = [
    ...users.map((u) => ({ key: String(u.id), value: [u.id], label: (<><UserAvatar user={u} className="size-5" /> {u.name}</>) })),
    ...(single
      ? []
      : [
          {
            key: "both",
            value: users.map((u) => u.id).sort(),
            label: (
              <>
                <span className="flex -space-x-1.5">
                  {users.map((u) => (
                    <UserAvatar key={u.id} user={u} className="size-5 ring-1 ring-background" />
                  ))}
                </span>
                Ortak
              </>
            ),
          },
        ]),
  ];
  return (
    <Choice
      look={look}
      value={[...ids].sort()}
      options={options}
      onSelect={onChange}
      display={
        <>
          {look !== "inline" && (
            <span className="flex -space-x-1.5">
              {owners.map((u) => (
                <UserAvatar key={u!.id} user={u!} className="size-4 ring-1 ring-background" />
              ))}
            </span>
          )}
          {owners.length > 1 ? "Ortak" : (owners[0]?.name ?? <Muted>Kimse</Muted>)}
        </>
      }
    />
  );
}

const MARK_LABEL: Record<MarkStatus, string> = { planned: "Planlı", done: "Yapıldı", missed: "Yapılmadı" };

/** Durum: planned, done (✓) or missed (✕). */
export function MarkProp({ status, onChange, look = "pill" }: { status: MarkStatus; onChange: (s: MarkStatus) => void; look?: Look }) {
  const icon = (s: MarkStatus) =>
    s === "done" ? <Check className="size-3.5 text-emerald-600" /> : s === "missed" ? <X className="size-3.5 text-red-500" /> : <span className="size-2 rounded-full bg-muted-foreground/50" />;
  return (
    <Choice
      look={look}
      value={status}
      options={(["planned", "done", "missed"] as MarkStatus[]).map((s) => ({ key: s, value: s, label: (<>{icon(s)} {MARK_LABEL[s]}</>) }))}
      onSelect={onChange}
      display={
        <span className={cn("inline-flex items-center gap-1", status === "done" && "text-emerald-600 dark:text-emerald-400", status === "missed" && "text-red-600 dark:text-red-400")}>
          {icon(status)} {MARK_LABEL[status]}
        </span>
      }
    />
  );
}
