// Events and habit logs of a date range from GET /api/items (one request). Task parts come from the store
// (tasks), so drag results show at once. The setters allow optimistic changes. See openwiki/calendar.md.
import type { CalendarEvent, CalendarItem, HabitLog } from "@shared/types.ts";
import { useCallback, useEffect, useState } from "react";
import { api } from "@/lib/api";
import { useStore } from "@/lib/store";

export function useCalendarItems(from: string, to: string) {
  const { state } = useStore();
  const v = state.versions;
  const [events, setEvents] = useState<CalendarEvent[]>([]);
  const [habitLogs, setHabitLogs] = useState<HabitLog[]>([]);
  const load = useCallback(() => {
    void api
      .get<CalendarItem[]>(`/api/items?from=${from}&to=${to}`)
      .then((items) => {
        setEvents(items.flatMap((i) => (i.type === "event" ? [i.event] : [])));
        setHabitLogs(items.flatMap((i) => (i.type === "habit" ? [i.log] : [])));
      })
      .catch(() => {});
  }, [from, to, state.activeGroupId]);
  useEffect(load, [
    load,
    v["calendarEvent.upsert"],
    v["calendarEvent.delete"],
    v["eventRules.changed"],
    v["habitLog.upsert"],
    v["habitLog.delete"],
    v["habit.changed"],
  ]);
  return { events, setEvents, habitLogs, setHabitLogs, reload: load };
}
