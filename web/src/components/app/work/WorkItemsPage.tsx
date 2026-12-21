import type { FocusRange, Task, UiFeatures } from "@shared/types.ts";
import { Briefcase } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { Button } from "@/components/ui/button";
import { api } from "@/lib/api";
import { isActiveWork, useStore } from "@/lib/store";
import { cn } from "@/lib/utils";
import { EmptyState, fmtSp, sumSp } from "../common";
import BacklogPage from "../backlog/BacklogPage";
import BoardPage from "../board/BoardPage";
import EpicsPage from "../epics/EpicsPage";

type Tab = "week" | "backlog" | "projects";
const TABS: { key: Tab; label: string }[] = [
  { key: "week", label: "Bu hafta" },
  { key: "backlog", label: "Backlog" },
  { key: "projects", label: "Projeler" },
];
const TAB_KEY = "la.workTab";

function useTab(): [Tab, (t: Tab) => void] {
  const [tab, setTab] = useState<Tab>(() => {
    const v = typeof localStorage !== "undefined" ? localStorage.getItem(TAB_KEY) : null;
    return v === "backlog" || v === "projects" ? v : "week";
  });
  return [
    tab,
    (t) => {
      setTab(t);
      try {
        localStorage.setItem(TAB_KEY, t);
      } catch {}
    },
  ];
}

function minutesLabel(min: number): string {
  if (min < 60) return `${min} dk`;
  const h = Math.floor(min / 60);
  const m = min % 60;
  return m ? `${h} sa ${m} dk` : `${h} sa`;
}

function useWorkFocusMinutes(taskIds: Set<number>, from: string | null, to: string | null): number | null {
  const { state } = useStore();
  const [range, setRange] = useState<FocusRange | null>(null);
  const v = state.versions;
  useEffect(() => {
    if (!from || !to || !state.uiFeatures.focus) return;
    void api.get<FocusRange>(`/api/focus/range?from=${from}&to=${to}`).then(setRange).catch(() => setRange(null));
  }, [from, to, state.uiFeatures.focus, v["focus.changed"]]);
  return useMemo(() => {
    if (!range) return null;
    let ms = 0;
    const now = Date.now();
    for (const s of range.sessions)
      for (const seg of s.segments)
        if (seg.kind === "work" && seg.taskId != null && taskIds.has(seg.taskId))
          ms += (seg.endedAt ? Date.parse(seg.endedAt) : now) - Date.parse(seg.startedAt);
    return Math.round(ms / 60000);
  }, [range, taskIds]);
}

function Stat({ label, value, sub }: { label: string; value: string; sub?: string }) {
  return (
    <div className="min-w-0 flex-1 rounded-lg border bg-card px-3 py-2">
      <p className="text-[11px] text-muted-foreground">{label}</p>
      <p className="text-lg font-semibold tabular-nums">{value}</p>
      {sub && <p className="text-[11px] text-muted-foreground tabular-nums">{sub}</p>}
    </div>
  );
}

function WeekSummary({ tasks }: { tasks: Task[] }) {
  const { state } = useStore();
  const live = tasks.filter((t) => !t.cancelledAt);
  const done = live.filter((t) => t.status === "done");
  const ids = useMemo(() => new Set(live.map((t) => t.id)), [live]);
  const sprint = state.activeSprint;
  const focusMin = useWorkFocusMinutes(ids, sprint?.startDate ?? null, sprint ? (sprint.endDate < state.today ? sprint.endDate : state.today) : null);
  return (
    <div className="flex flex-wrap gap-2">
      <Stat label="Biten görev" value={`${done.length}/${live.length}`} sub={live.length ? `%${Math.round((done.length / live.length) * 100)}` : undefined} />
      <Stat label="Biten efor" value={`${fmtSp(sumSp(done))}/${fmtSp(sumSp(live))} SP`} />
      {state.uiFeatures.focus && <Stat label="İşe odak" value={focusMin == null ? "…" : minutesLabel(focusMin)} sub="bu sprint" />}
    </div>
  );
}

export default function WorkItemsPage() {
  const { state, dispatch } = useStore();
  const [tab, setTab] = useTab();
  const sprintWork = useMemo(
    () =>
      state.activeSprint && state.me
        ? Object.values(state.tasks).filter((t) => t.isWork && t.assigneeIds.includes(state.me!.id) && isActiveWork(t, state))
        : [],
    [state.tasks, state.activeSprint, state.plannedSprint, state.activeSprintIds, state.me],
  );

  if (!state.uiFeatures.work)
    return (
      <EmptyState title="İş takibi kapalı.">
        <p className="max-w-sm text-sm text-muted-foreground">Şirket işlerini ayrı bir sekmede takip etmek için Ayarlar'dan açabilirsin.</p>
        <Button variant="outline" size="sm" onClick={() => void enableWork(dispatch, state.onboarded)}>
          <Briefcase className="size-4" /> İş takibini aç
        </Button>
      </EmptyState>
    );

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <nav className="inline-flex items-center gap-0.5 rounded-lg bg-muted p-0.5" aria-label="İş görünümleri">
          {TABS.map((t) => (
            <button
              key={t.key}
              onClick={() => setTab(t.key)}
              aria-current={t.key === tab ? "page" : undefined}
              className={cn(
                "flex h-7 items-center rounded-md px-3 text-sm transition-colors",
                t.key === tab ? "bg-background font-medium shadow-sm" : "text-muted-foreground hover:text-foreground",
              )}
            >
              {t.label}
            </button>
          ))}
        </nav>
      </div>
      {tab === "week" && (
        <>
          {state.activeSprint && <WeekSummary tasks={sprintWork} />}
          <BoardPage workOnly />
        </>
      )}
      {tab === "backlog" && <BacklogPage workOnly />}
      {tab === "projects" && <EpicsPage workOnly />}
    </div>
  );
}

async function enableWork(dispatch: ReturnType<typeof useStore>["dispatch"], onboarded: boolean) {
  const res = await api.put<{ uiFeatures: UiFeatures; onboarded: boolean }>("/api/me/ui-prefs", { features: { work: true } });
  dispatch({ type: "uiPrefs", uiFeatures: res.uiFeatures, onboarded: res.onboarded ?? onboarded });
}
