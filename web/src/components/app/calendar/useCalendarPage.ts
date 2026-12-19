// Shared hooks and pure helpers used by both CalendarPage (7 days) and TodayPage (1 day).
import { useEffect, useState } from "react";
import { usePanel } from "../DetailPanel";
import { useTaskDialog } from "../TaskDialog";
import type { GridItem } from "./CalendarGrid";
import { isUnmarked, nowMinutes } from "./eventMeta";

/** Current local time in minutes since midnight, refreshed every 60 seconds. */
export function useNowMinute(): number {
  const [nowMin, setNowMin] = useState(nowMinutes);
  useEffect(() => {
    const t = setInterval(() => setNowMin(nowMinutes()), 60_000);
    return () => clearInterval(t);
  }, []);
  return nowMin;
}

/** Past planned items that have not been marked done/missed (each multi-segment item counted once). */
export function computeUnmarked(items: GridItem[], today: string, nowMin: number): GridItem[] {
  return items.filter((i) => {
    if (i.kind === "habit")
      return (
        i.habit.kind === "good" &&
        (!i.segment || items.find((x) => x.kind === "habit" && x.log.id === i.log.id) === i) &&
        isUnmarked(i.log, today, nowMin)
      );
    if (i.kind === "event")
      return (!i.segment || items.find((x) => x.kind === "event" && x.event.id === i.event.id) === i) && isUnmarked(i.event, today, nowMin);
    return (!i.segment || items.find((x) => x.kind === "block" && x.block.id === i.block.id) === i) && isUnmarked(i.block, today, nowMin);
  });
}

/** Opens any GridItem in the appropriate DetailPanel view (task, event, ordinary, or habit). */
export function useOpenGridItem(): (it: GridItem) => void {
  const { openTask } = useTaskDialog();
  const detail = usePanel();
  return (it: GridItem) => {
    if (it.kind === "block") openTask(it.task.id, { blockId: it.block.id });
    else if (it.kind === "habit") detail.open({ kind: "habit", draft: { ...it.log } });
    else if (it.event.ordinary) detail.open({ kind: "ordinary", draft: { ...it.event } });
    else detail.open({ kind: "event", draft: { ...it.event } });
  };
}
