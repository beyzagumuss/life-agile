// One look for calendar items on Bugün and Takvim: timed boxes, routine bands and all-day cards.
// Both pages keep their own placing, dragging and clicks; only the look lives here. See openwiki/calendar.md (Look).
import type { BadHabit, CalendarEvent, Category, HabitLog, MarkStatus, Task, TaskBlock, User } from "@shared/types.ts";
import { Check, CircleCheck, TriangleAlert, X, type LucideIcon } from "lucide-react";
import type { State as AppState } from "@/lib/store";
import { cn } from "@/lib/utils";
import { CategoryDot, UserAvatar } from "../common";
import { kindMeta } from "./eventMeta";

/** The item shapes of both pages: a task part ("part" on Bugün, "block" on Takvim), an event or a habit log. */
export type LookSource =
  | { kind: "part" | "block"; task: Task; block: TaskBlock; status: MarkStatus }
  | { kind: "event"; event: CalendarEvent; status: MarkStatus }
  | { kind: "habit"; log: HabitLog; habit: BadHabit; status: MarkStatus };

export interface Look {
  title: string;
  /** Edge and tint color: category (task), kind (event) or habit color. */
  color: string;
  icon: LucideIcon | null;
  iconColor: string | undefined;
  category: Category | null;
  people: User[];
  status: MarkStatus;
  /** From a repeating rule (a duty such as a work day): drawn quiet, dashed and without a color fill. */
  routine: boolean;
  /** A planned or missed good habit: dashed outline until it is done. */
  dashed: boolean;
  /** "2/3" for a task split into parts. */
  parts: string | null;
}

export function lookOf(state: AppState, it: LookSource): Look {
  const user = (id: number) => state.users.find((u) => u.id === id);
  const users = (ids: number[]) => ids.map(user).filter((u): u is User => !!u);
  if (it.kind === "event") {
    const meta = kindMeta(it.event.kind);
    return {
      title: it.event.title,
      color: meta.color,
      icon: meta.icon,
      iconColor: meta.color,
      category: null,
      people: users(it.event.attendeeIds),
      status: it.status,
      routine: it.event.ruleId != null,
      dashed: false,
      parts: null,
    };
  }
  if (it.kind === "habit") {
    const good = it.habit.kind === "good";
    return {
      title: it.habit.name,
      color: it.habit.color,
      icon: good ? CircleCheck : TriangleAlert,
      iconColor: it.habit.color,
      category: null,
      people: users([it.log.userId]),
      status: it.status,
      routine: false,
      dashed: good && it.log.status !== "done",
      parts: null,
    };
  }
  const category = state.categories.find((c) => c.id === it.task.categoryId) ?? null;
  const n = it.task.blocks.length;
  return {
    title: it.task.title,
    color: category?.color ?? "#64748b",
    icon: null,
    iconColor: undefined,
    category,
    people: users(it.task.assigneeIds),
    status: it.status,
    routine: it.task.recurringRuleId != null,
    dashed: false,
    parts: n > 1 ? `${it.task.blocks.findIndex((b) => b.id === it.block.id) + 1}/${n}` : null,
  };
}

/** Classes of a timed box (the caller adds its position, size and pointer handling). */
export function timedClass(l: Look): string {
  return cn(
    "@container overflow-hidden rounded-md px-1.5 py-0.5 text-[11px] leading-tight shadow-sm",
    l.routine ? "border border-dashed bg-muted/40 text-muted-foreground shadow-none" : "border-l-[3px]",
    l.people.length > 1 ? "@[64px]:pr-9" : l.people.length ? "@[64px]:pr-5" : "",
    l.status !== "planned" && "opacity-60",
  );
}

export function timedStyle(l: Look): React.CSSProperties {
  if (l.routine) return {};
  return {
    borderLeftColor: l.color,
    backgroundColor: `color-mix(in oklab, ${l.color} 16%, var(--background))`,
    ...(l.dashed ? { outline: `1px dashed ${l.color}`, outlineOffset: "-1px" } : {}),
  };
}

function StatusIcon({ status }: { status: MarkStatus }) {
  if (status === "done") return <Check className="size-3 shrink-0 text-emerald-600" />;
  if (status === "missed") return <X className="size-3 shrink-0 text-red-500" />;
  return null;
}

/** Title line: status, icon or category dot, title, part number. */
export function LookTitle({ l, className }: { l: Look; className?: string }) {
  const Icon = l.icon;
  return (
    <p className={cn("flex min-w-0 items-center gap-1 truncate font-medium", l.status === "missed" && "line-through", className)}>
      <StatusIcon status={l.status} />
      {Icon && <Icon className="size-3 shrink-0" style={{ color: l.iconColor }} />}
      {l.category && <CategoryDot category={l.category} className="size-1.5" />}
      <span className={cn("truncate", l.routine && "text-foreground/80")}>{l.title}</span>
      {l.parts && <span className="shrink-0 font-normal text-muted-foreground">{l.parts}</span>}
    </p>
  );
}

/** Whose item it is: a soft person-color strip on the right edge and small photos in the top-right corner. */
export function PersonMarks({ people, strip = true, photos = true }: { people: User[]; strip?: boolean; photos?: boolean }) {
  if (people.length === 0) return null;
  const bg =
    people.length === 1
      ? people[0].color
      : `linear-gradient(to bottom, ${people.map((u, i) => `${u.color} ${(i * 100) / people.length}% ${((i + 1) * 100) / people.length}%`).join(", ")})`;
  return (
    <>
      {strip && <span className="pointer-events-none absolute inset-y-0 right-0 w-[3px] opacity-70" style={{ background: bg }} aria-hidden />}
      {photos && (
        <span className="pointer-events-none absolute top-0.5 right-1.5 hidden -space-x-1 @[64px]:flex" aria-hidden>
          {people.map((u) => (
            <UserAvatar key={u.id} user={u} className="size-3.5 text-[7px] ring-1 ring-background" />
          ))}
        </span>
      )}
    </>
  );
}

/** Background of a routine band (8 hours or more, e.g. a work day): dashed and quiet. */
export function bandClass(status: MarkStatus): string {
  return cn("rounded-md border border-dashed bg-muted/40", status !== "planned" && "opacity-60");
}

/** Label of a routine band: "Mesai · 09:00–18:00" with the photos on the right. */
export function BandLabel({ l, time }: { l: Look; time: string }) {
  const Icon = l.icon;
  return (
    <span className="@container relative flex w-full min-w-0 items-center gap-1 text-[11px] leading-tight text-muted-foreground">
      <StatusIcon status={l.status} />
      {Icon && <Icon className="size-3 shrink-0" style={{ color: l.iconColor }} />}
      <span className={cn("truncate", l.people.length > 1 ? "@[64px]:pr-8" : "@[64px]:pr-4")}>
        <span className={cn("font-medium text-foreground", l.status === "missed" && "line-through")}>{l.title}</span> · {time}
      </span>
      <span className="absolute top-0 right-0 hidden -space-x-1 @[64px]:flex">
        {l.people.map((u) => (
          <UserAvatar key={u.id} user={u} className="size-3.5 text-[7px] ring-1 ring-background" />
        ))}
      </span>
    </span>
  );
}

/** Compact all-day card (a week column): the Bugün row look without the mark buttons. */
export function AllDayCard({ l, className, ...rest }: { l: Look } & React.HTMLAttributes<HTMLDivElement>) {
  return (
    <div
      {...rest}
      className={cn(
        "flex min-w-0 items-center gap-1 rounded-md border bg-card px-1.5 py-1 text-[11px] leading-tight",
        l.routine && "border-dashed bg-muted/40 text-muted-foreground",
        l.dashed && "border-dashed",
        l.status !== "planned" && "opacity-60",
        className,
      )}
    >
      <LookTitle l={l} className="flex-1" />
      <span className="flex shrink-0 -space-x-1">
        {l.people.map((u) => (
          <UserAvatar key={u.id} user={u} className="size-3.5 text-[7px] ring-1 ring-background" />
        ))}
      </span>
    </div>
  );
}
