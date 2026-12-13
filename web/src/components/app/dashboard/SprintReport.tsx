// One sprint's numbers (GET /api/sprints/:id/report): shown in the retro step and on the dashboard,
// so both talk about the same data. See openwiki/metrics.md "Sprint report".
import type { SpSource, SprintReport as Report } from "@shared/types.ts";
import { CalendarClock, CircleCheck, Repeat, TriangleAlert, X } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { CartesianGrid, Legend, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { api } from "@/lib/api";
import { fmt, shortDate } from "@/lib/dates";
import { hoverProps, markStyle, PartnerTag, usePartnerMark } from "@/lib/hover";
import { useStore } from "@/lib/store";
import { cn } from "@/lib/utils";
import { durationLabel } from "@/lib/focus";
import { Assignees, fmtSp, UserAvatar } from "../common";
import { useTaskDialog } from "../TaskDialog";
import { AXIS, Panel, SOURCE_COLOR, TOOLTIP } from "./parts";

const SOURCE_LABEL: Record<SpSource, string> = { task: "Görevler", event: "Etkinlikler", habit: "Alışkanlıklar" };
const SOURCE_FILL: Record<SpSource, string> = { task: "var(--primary)", ...SOURCE_COLOR };
const ITEM_LABEL = { part: "Görev parçası", event: "Etkinlik", habit: "Alışkanlık" } as const;

export function useSprintReport(sprintId: number | undefined, userId: number | null = null): Report | null {
  const { state } = useStore();
  const v = state.versions;
  const [report, setReport] = useState<Report | null>(null);
  useEffect(() => {
    if (!sprintId) return setReport(null);
    void api
      .get<Report>(`/api/sprints/${sprintId}/report${userId ? `?userId=${userId}` : ""}`)
      .then(setReport)
      .catch(() => setReport(null));
  }, [sprintId, userId, v["task.upsert"], v["task.delete"], v["calendarEvent.upsert"], v["habitLog.upsert"], v["sprint.changed"], v["focus.changed"]]);
  return report;
}

function Box({ label, value, sub, tone, hoverKey }: { label: string; value: React.ReactNode; sub?: React.ReactNode; tone?: "good" | "warn"; hoverKey: string }) {
  const mark = usePartnerMark(hoverKey);
  return (
    <div {...hoverProps(hoverKey)} className={cn("relative rounded-lg border p-3", mark && "ring-2")} style={markStyle(mark)}>
      <PartnerTag mark={mark} />
      <p className="text-xs text-muted-foreground">{label}</p>
      <p className="text-xl font-semibold tabular-nums">{value}</p>
      {sub && <p className={cn("text-xs text-muted-foreground", tone === "good" && "text-emerald-600", tone === "warn" && "text-amber-600")}>{sub}</p>}
    </div>
  );
}

/** Planned and done SP of one source as a bar with a filled part. */
function SourceBar({ source, planned, done, max, hoverKey }: { source: SpSource; planned: number; done: number; max: number; hoverKey: string }) {
  const mark = usePartnerMark(hoverKey);
  return (
    <div {...hoverProps(hoverKey)} className={cn("relative space-y-1 rounded-md p-1 -m-1", mark && "ring-2")} style={markStyle(mark)}>
      <PartnerTag mark={mark} />
      <div className="flex items-center gap-2 text-xs">
        <span className="size-2 rounded-full" style={{ background: SOURCE_FILL[source] }} />
        <span>{SOURCE_LABEL[source]}</span>
        <span className="ml-auto tabular-nums text-muted-foreground">
          <b className="text-foreground">{fmtSp(done)}</b> / {fmtSp(planned)} SP
        </span>
      </div>
      <div className="h-2 overflow-hidden rounded-full bg-muted">
        <div
          className="relative h-full rounded-full"
          style={{ width: `${(planned / max) * 100}%`, background: `color-mix(in oklab, ${SOURCE_FILL[source]} 30%, transparent)` }}
        >
          <div className="absolute inset-y-0 left-0 rounded-full" style={{ width: planned ? `${(done / planned) * 100}%` : 0, background: SOURCE_FILL[source] }} />
        </div>
      </div>
    </div>
  );
}

function HoverRow({ hoverKey, className, children }: { hoverKey: string; className?: string; children: React.ReactNode }) {
  const mark = usePartnerMark(hoverKey);
  return (
    <li {...hoverProps(hoverKey)} className={cn("relative rounded", mark && "ring-2", className)} style={markStyle(mark)}>
      <PartnerTag mark={mark} />
      {children}
    </li>
  );
}

export function SprintReport({ report: r, className }: { report: Report; className?: string }) {
  const { state } = useStore();
  const { openTask } = useTaskDialog();
  const s = r.stats;
  const sid = s.sprint.id;
  const max = Math.max(1, ...(["task", "event", "habit"] as SpSource[]).map((k) => s.bySource[k].planned));
  const burn = r.burndown.map((b) => ({ ...b, name: fmt(b.date, "EEE") }));
  const burnMark = usePartnerMark(`report:${sid}:burndown`);
  return (
    <div className={cn("space-y-4", className)}>
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
        {s.perUser.map((p) => {
          const u = state.users.find((x) => x.id === p.userId);
          const hit = p.targetSp > 0 && p.doneSp >= p.targetSp;
          return (
            <Box
              key={p.userId}
              hoverKey={`report:${sid}:user:${p.userId}`}
              label={u?.name ?? ""}
              value={
                <>
                  {fmtSp(p.doneSp)}
                  <span className="text-sm font-normal text-muted-foreground"> / {p.targetSp} SP</span>
                </>
              }
              sub={p.targetSp > 0 ? (hit ? "Hedef tuttu" : `Hedef: %${Math.round((p.doneSp / p.targetSp) * 100)}`) : "Hedef yok"}
              tone={hit ? "good" : undefined}
            />
          );
        })}
        <Box
          hoverKey={`report:${sid}:totalSp`}
          label="Toplam SP"
          value={
            <>
              {fmtSp(s.totalDoneSp)}
              <span className="text-sm font-normal text-muted-foreground"> / {fmtSp(s.totalPlannedSp)}</span>
            </>
          }
          sub={`${s.doneCount} / ${s.taskCount} görev tamam`}
        />
        <Box hoverKey={`report:${sid}:unplanned`} label="Plan dışı iş" value={`${s.unplannedCount} iş`} sub={`${fmtSp(s.unplannedSp)} SP · ${fmtSp(s.unplannedDoneSp)} SP bitti`} />
        <Box
          hoverKey={`report:${sid}:open`}
          label="Açık kalan"
          value={`${r.open.count} iş`}
          sub={r.open.count ? `${fmtSp(r.open.sp)} SP backlog'a döner` : "Hepsi bitti"}
          tone={r.open.count ? "warn" : "good"}
        />
        {r.focus && (
          <Box
            hoverKey={`report:${sid}:focus`}
            label="Odak süresi"
            value={durationLabel(
              r.focus.users.filter((f) => s.perUser.some((p) => p.userId === f.userId) || s.perUser.length === 0).reduce((sum, f) => sum + (f.workMs ?? 0), 0),
            )}
            sub={
              <span className="block space-y-0.5">
                {r.focus.users
                  .filter((f) => s.perUser.some((p) => p.userId === f.userId))
                  .map((f) => {
                    const u = state.users.find((x) => x.id === f.userId);
                    return (
                      <span key={f.userId} className="block">
                        {u?.name}:{" "}
                        {f.workMs === null
                          ? "paylaşmıyor"
                          : `${durationLabel(f.workMs)}${f.spPerHour !== null ? ` · ${String(f.spPerHour).replace(".", ",")} SP/sa` : ""}`}
                      </span>
                    );
                  })}
              </span>
            }
          />
        )}
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <div {...hoverProps(`report:${sid}:burndown`)} className={cn("relative rounded-lg", burnMark && "ring-2")} style={markStyle(burnMark)}>
          <PartnerTag mark={burnMark} />
          <Panel title="Burndown" hint="Sprintte kalan görev SP'si ve ideal çizgi.">
            <div className="h-48">
              <ResponsiveContainer>
                <LineChart data={burn} margin={{ left: -20, right: 8, top: 4 }}>
                  <CartesianGrid vertical={false} stroke="var(--border)" />
                  <XAxis dataKey="name" tick={AXIS} tickLine={false} axisLine={false} />
                  <YAxis tick={AXIS} tickLine={false} axisLine={false} allowDecimals={false} />
                  <Tooltip {...TOOLTIP} cursor={{ stroke: "var(--border)" }} />
                  <Legend iconType="plainline" wrapperStyle={{ fontSize: 12 }} />
                  <Line dataKey="ideal" name="İdeal" stroke="var(--muted-foreground)" strokeWidth={2} strokeDasharray="4 4" dot={false} />
                  <Line dataKey="remaining" name="Kalan" stroke="var(--foreground)" strokeWidth={2} dot={{ r: 3 }} connectNulls={false} />
                </LineChart>
              </ResponsiveContainer>
            </div>
          </Panel>
        </div>
        <Panel title="SP dağılımı" hint="Planlanan ve tamamlanan SP: görevler, etkinlikler, alışkanlıklar.">
          <div className="space-y-3">
            {(["task", "event", "habit"] as SpSource[]).map((k) => (
              <SourceBar key={k} hoverKey={`report:${sid}:source:${k}`} source={k} planned={s.bySource[k].planned} done={s.bySource[k].done} max={max} />
            ))}
          </div>
          {s.perUser.length > 1 && (
            <div className="space-y-1 border-t pt-2 text-xs text-muted-foreground">
              {s.perUser.map((p) => {
                const u = state.users.find((x) => x.id === p.userId);
                return (
                  <p key={p.userId} className="flex items-center gap-1.5">
                    <UserAvatar user={u} className="size-4" />
                    {u?.name}: görev {fmtSp(p.bySource.task.done)} · etkinlik {fmtSp(p.bySource.event.done)} · alışkanlık {fmtSp(p.bySource.habit.done)} SP
                  </p>
                );
              })}
            </div>
          )}
        </Panel>
      </div>

      <div className="grid gap-4 lg:grid-cols-3">
        <Panel title="Açık kalan işler" hint="Bitmeyen görevler (tekrarlayanlar hariç).">
          {r.open.tasks.length === 0 && <p className="text-sm text-muted-foreground">Açık iş yok.</p>}
          <ul className="space-y-1">
            {r.open.tasks.map((t) => (
              <HoverRow key={t.id} hoverKey={`task:${t.id}`}>
                <button className="flex w-full items-center gap-2 rounded px-1 py-0.5 text-left text-sm hover:bg-accent" onClick={() => openTask(t.id)}>
                  <Assignees ids={t.assigneeIds} className="[&>*]:size-4 [&>*]:text-[8px]" />
                  <span className="min-w-0 flex-1 truncate">{t.title}</span>
                  <span className="shrink-0 text-xs text-muted-foreground tabular-nums">{t.sp == null ? "puansız" : `${fmtSp(t.sp)} SP`}</span>
                </button>
              </HoverRow>
            ))}
          </ul>
        </Panel>
        <Panel title="Kaçanlar" hint="Yapılmadı işaretlenen parçalar, etkinlikler ve alışkanlıklar; aynı madde bir satırda.">
          {r.missed.length === 0 && <p className="text-sm text-muted-foreground">Kaçan yok.</p>}
          {r.missed.length > 0 && <MissedList missed={r.missed} sid={sid} />}
          {r.unmarked > 0 && (
            <p className="flex items-center gap-1.5 text-xs text-amber-600">
              <TriangleAlert className="size-3.5" /> {r.unmarked} geçmiş madde işaretlenmedi
            </p>
          )}
        </Panel>
        <Panel title="Alışkanlıklar" hint="Bu sprintin günlerinde.">
          {r.habits.length === 0 && <p className="text-sm text-muted-foreground">Kayıt yok.</p>}
          <ul className="space-y-1 text-sm">
            {r.habits.map((h) => (
              <HoverRow key={h.habitId} hoverKey={`report:${sid}:habit:${h.habitId}`} className="flex items-center gap-2 px-1 py-0.5">
                {h.kind === "good" ? (
                  <CircleCheck className="size-3.5 shrink-0" style={{ color: h.color }} />
                ) : (
                  <TriangleAlert className="size-3.5 shrink-0" style={{ color: h.color }} />
                )}
                <span className="min-w-0 flex-1 truncate">{h.name}</span>
                <span className="shrink-0 text-xs text-muted-foreground tabular-nums">
                  {h.kind === "good" ? `${h.done} kez yapıldı${h.missed ? ` · ${h.missed} kaçtı` : ""}` : `${h.done} kez`}
                </span>
              </HoverRow>
            ))}
          </ul>
        </Panel>
      </div>
    </div>
  );
}

type Missed = Report["missed"][number];

const MISSED_ORDER: Missed["type"][] = ["part", "habit", "event"];
const MISSED_GROUP: Record<Missed["type"], string> = {
  part: "Görevler",
  habit: "Alışkanlıklar",
  event: "Etkinlikler",
};

function MissedList({ missed, sid }: { missed: Missed[]; sid: number }) {
  const groups = useMemo(() => {
    const byKey = new Map<string, { type: Missed["type"]; title: string; dates: string[]; userIds: number[] }>();
    for (const m of missed) {
      const key = `${m.type}:${m.title}`;
      const g = byKey.get(key) ?? { type: m.type, title: m.title, dates: [], userIds: [] };
      g.dates.push(m.date);
      g.userIds.push(...m.userIds);
      byKey.set(key, g);
    }
    const rows = [...byKey.values()].map((g) => ({
      ...g,
      dates: [...new Set(g.dates)].sort(),
      userIds: [...new Set(g.userIds)],
    }));
    rows.sort((a, b) => b.dates.length - a.dates.length || a.title.localeCompare(b.title, "tr"));
    return MISSED_ORDER.map((type) => ({
      type,
      rows: rows.filter((r) => r.type === type),
    })).filter((g) => g.rows.length > 0);
  }, [missed]);
  const distinct = groups.reduce((n, g) => n + g.rows.length, 0);
  return (
    <div className="space-y-3">
      <p className="text-xs text-muted-foreground">
        {missed.length} kez kaçtı · {distinct} farklı madde
      </p>
      {groups.map((g) => (
        <div key={g.type} className="space-y-1">
          <p className="flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
            {g.type === "event" ? (
              <CalendarClock className="size-3.5" />
            ) : g.type === "habit" ? (
              <Repeat className="size-3.5" />
            ) : (
              <X className="size-3.5 text-red-500" />
            )}
            {MISSED_GROUP[g.type]}
          </p>
          <ul className="divide-y rounded-md border">
            {g.rows.map((row) => (
              <MissedRow
                key={row.title}
                hoverKey={`report:${sid}:missed:${row.type}:${row.title}`}
                title={row.title}
                dates={row.dates}
                userIds={row.userIds}
                label={ITEM_LABEL[row.type]}
              />
            ))}
          </ul>
        </div>
      ))}
    </div>
  );
}

function MissedRow({
  hoverKey,
  title,
  dates,
  userIds,
  label,
}: {
  hoverKey: string;
  title: string;
  dates: string[];
  userIds: number[];
  label: string;
}) {
  const [open, setOpen] = useState(false);
  const shown = open ? dates : dates.slice(0, 4);
  const more = dates.length - shown.length;
  return (
    <HoverRow hoverKey={hoverKey} className="space-y-1 px-2.5 py-2 text-sm">
      <div className="flex items-center gap-2" title={label}>
        <Assignees ids={userIds} className="[&>*]:size-4 [&>*]:text-[8px]" />
        <span className="min-w-0 flex-1 truncate">{title}</span>
        <span className="shrink-0 rounded-full bg-red-500/10 px-2 py-0.5 text-xs font-medium text-red-600 tabular-nums dark:text-red-400">
          {dates.length}×
        </span>
      </div>
      <div className="flex flex-wrap gap-1">
        {shown.map((d) => (
          <span key={d} className="rounded bg-muted px-1.5 py-0.5 text-[11px] text-muted-foreground tabular-nums">
            {shortDate(d)}
          </span>
        ))}
        {more > 0 && (
          <button
            type="button"
            className="rounded px-1.5 py-0.5 text-[11px] text-muted-foreground underline-offset-2 hover:underline"
            onClick={() => setOpen(true)}
          >
            +{more} gün
          </button>
        )}
        {open && dates.length > 4 && (
          <button
            type="button"
            className="rounded px-1.5 py-0.5 text-[11px] text-muted-foreground underline-offset-2 hover:underline"
            onClick={() => setOpen(false)}
          >
            daha az
          </button>
        )}
      </div>
    </HoverRow>
  );
}
