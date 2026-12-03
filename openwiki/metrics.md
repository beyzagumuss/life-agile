# Dashboard metrics

Code: `server/src/domain/metrics.ts`, `GET /api/metrics`, `web/src/components/app/dashboard/`.

All metrics use closed sprints plus the active sprint (marked "devam ediyor").

## Person filter

The dashboard has a selector "Toplam · <person> · <person>" (saved per device in `la.dashUser`). `GET /api/metrics?userId=` computes every metric from that person's work only:

- Tasks count when the person is an assignee. A shared task counts for each of its people; in "Toplam" it counts once.
- Hit rate: only that person's row. Recurring compliance: only rules the person is assigned to. Habits: only that person's logs.
- Velocity shows one bar series: the total, or the chosen person.

| Metric | Definition |
|---|---|
| Velocity | SP done per sprint (tasks, events and habit logs): total and per person. Line for the target. |
| SP dağılımı | Done SP per sprint as stacked bars: tasks, events, habit logs (`SprintStats.bySource`). The person filter applies. |
| Target hit rate | Share of closed sprints where SP done ≥ target, per person and total. |
| Burndown | Active sprint: remaining SP at the end of each day vs ideal line. Remaining = planned SP − SP done until that day (`done_at`). |
| Carry-over rate | Per sprint: tasks with `carried_from_sprint_id` = previous sprint / (tasks in the previous sprint + carried tasks). Tile: last sprint. Panel "Devreden iş oranı": a line per sprint, the last sprint with its change from the sprint before (green when it drops), the average, and carried/base task counts. Lower is better. |
| Recurring compliance | Per rule, last 4 sprints: done / counted occurrences, missed count. Counted = past days plus today when marked. Current streak. |
| Category distribution | SP done per category, last 4 sprints and all time. |
| Estimate accuracy | Per SP value (0, 0.5, 1–5): median hours from `started_at` to `done_at`. Only tasks with both values. |
| Completion | Tasks done / tasks planned per sprint. |
| Good habits | Per habit: this week (change against last week to the same weekday), active days in 30 days, current streak, longest streak in 90 days, last 8 weeks. See [habits.md](habits.md). Shown also when there is no sprint yet. |
| Bad habits | Per habit: this week (change against last week to the same weekday), last 30 days, last 8 weeks, clean days, longest clean run in 90 days. See [habits.md](habits.md). Shown also when there is no sprint yet. |
| Unplanned work | Per sprint: tasks with `unplanned_at`, their SP, done SP and the share of done SP that was unplanned. |

The past sprint list shows goal, SP per person, target, and retro items.
