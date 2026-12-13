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
| Velocity | SP done per sprint (tasks, events and good-habit logs): total and per person. |
| Toplam SP ve hedef | Done SP and target per sprint, plus a dotted red `Potansiyel` line (`totalDoneSp + badHabitSp`) when bad-habit SP exists. |
| SP dağılımı | Done SP per sprint as stacked bars: tasks, events, good-habit logs (`SprintStats.bySource`), plus a dashed red cap for `badHabitSp` (lost capacity, excluded from real done SP). The person filter applies. |
| Target hit rate | Share of closed sprints where SP done ≥ target, per person and total. |
| Burndown | Remaining task SP at the end of each day vs ideal line. Remaining = planned SP − SP done until that day (`done_at`). Work done after the last day (before close) counts on the last day. Shown in the sprint report. |
| Bu sprint | The sprint report of the active sprint (see below). |
| Carry-over rate | Per sprint: tasks with `carried_from_sprint_id` = previous sprint / (tasks in the previous sprint + carried tasks). Tile: last sprint. Panel "Devreden iş oranı": a line per sprint, the last sprint with its change from the sprint before (green when it drops), the average, and carried/base task counts. Lower is better. |
| Recurring tasks | Per rule, last 4 sprints: done / counted occurrences, missed count. Counted = past days plus today when marked. Current streak. Also a day grid of the last 18 weeks (`daysFrom`, `days`: done and all occurrences per day, cancelled ones left out), `firstDate`, and all-time `allDone` / `allMissed`. Shown on the Tekrarlayanlar page under each duty (not on the dashboard). A "N times a week" occurrence goes on the day of its part; one without a part counts only in the totals. |
| Category distribution | SP done per category, last 4 sprints and all time. |
| Estimate accuracy | Per SP value (0, 0.5, 1–5): median hours from `started_at` to `done_at`. Only tasks with both values. |
| Completion | Tasks done / tasks planned per sprint. |
| Good habits | One card per habit: day grid of 18 weeks, streak, days since start, total, periods below the goal. See [habits.md](habits.md#dashboard-stats). Shown also when there is no sprint yet. |
| Bad habits | One card per habit: day grid of 18 weeks, clean days, longest clean run in 90 days, this week, limit breaks. See [habits.md](habits.md#dashboard-stats). Shown also when there is no sprint yet. |
| Unplanned work | Per sprint: tasks with `unplanned_at`, their SP, done SP and the share of done SP that was unplanned. |

The past sprint list shows goal, SP per person, target, and retro items.

## Sprint report

One view of one sprint's numbers (`web/src/components/app/dashboard/SprintReport.tsx`, data from `GET /api/sprints/:id/report`, `sprintReport` in `server/src/domain/metrics.ts`). The retro step shows it for the sprint that closes, so the team talks about data; the dashboard shows it for the active sprint. The person filter applies.

- Tiles: done / target SP per person, total SP and done tasks, unplanned work, and open tasks (retro only; hidden on the dashboard).
- Burndown of that sprint.
- SP split: planned and done SP of tasks, events and habit logs, and per person.
- Open tasks (not recurring), with SP (retro only; hidden on the dashboard). A click opens the task.
- Missed (`missedSummary`): aggregated totals (missed records, missed SP, distinct missed tasks) broken down by kind (Görevler, Sorumluluklar, Alışkanlıklar, Etkinlikler) and by task category, plus the count of past planned items that nobody marked.
- Habits: logs per habit in the sprint dates (good: done and missed; bad: count).
- Odak süresi: focus time per person in the sprint dates and SP per focus hour ([focus.md](focus.md)). Hidden for a person who does not share focus stats.
