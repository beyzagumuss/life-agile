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
| Burndown | Remaining task SP at the end of each day vs ideal line. Remaining = planned SP − SP done until that day (`done_at`). Work done after the last day (before close) counts on the last day. Shown in the sprint report. |
| Bu sprint | The sprint report of the active sprint (see below). |
| Carry-over rate | Per sprint: tasks with `carried_from_sprint_id` = previous sprint / (tasks in the previous sprint + carried tasks). Tile: last sprint. Panel "Devreden iş oranı": a line per sprint, the last sprint with its change from the sprint before (green when it drops), the average, and carried/base task counts. Lower is better. |
| Recurring tasks | Per rule, last 4 sprints: done / counted occurrences, missed count. Counted = past days plus today when marked. Current streak. Also a day grid of the last 18 weeks (`daysFrom`, `days`: done and all occurrences per day, cancelled ones left out), `firstDate`, and all-time `allDone` / `allMissed`. Shown as cards (`RecurringCard`, a dot in the color of the rule's category, the 4-sprint rate as a badge): grid (same `DayGrid` as the habits), Seri, Başlayalı, Tamamlanan, Yapılmayan. A "N times a week" occurrence goes on the day of its part; one without a part counts only in the totals. The Tekrarlayanlar page shows the same grid under each of my duties. |
| Category distribution | SP done per category, last 4 sprints and all time. |
| Estimate accuracy | Per SP value (0, 0.5, 1–5): median hours from `started_at` to `done_at`. Only tasks with both values. |
| Completion | Tasks done / tasks planned per sprint. |
| Good habits | One card per habit: day grid of 18 weeks, streak, days since start, total, periods below the goal. See [habits.md](habits.md#dashboard-stats). Shown also when there is no sprint yet. |
| Bad habits | One card per habit: day grid of 18 weeks, clean days, longest clean run in 90 days, this week, limit breaks. See [habits.md](habits.md#dashboard-stats). Shown also when there is no sprint yet. |
| Unplanned work | Per sprint: tasks with `unplanned_at`, their SP, done SP and the share of done SP that was unplanned. |

The past sprint list shows goal, SP per person, target, and retro items.

## Sprint report

One view of one sprint's numbers (`web/src/components/app/dashboard/SprintReport.tsx`, data from `GET /api/sprints/:id/report`, `sprintReport` in `server/src/domain/metrics.ts`). The retro step shows it for the sprint that closes, so the team talks about data; the dashboard shows it for the active sprint. The person filter applies.

- Tiles: done / target SP per person, total SP and done tasks, unplanned work, open tasks (they go back to the backlog at close).
- Burndown of that sprint.
- SP split: planned and done SP of tasks, events and habit logs, and per person.
- Open tasks (not recurring), with SP. A click opens the task.
- Missed: parts of the sprint's tasks, events and habit logs in the sprint dates marked "Yapılmadı". The count of past planned items that nobody marked. The "Kaçanlar" panel groups them by kind (Görevler, Alışkanlıklar, Etkinlikler) and then by title: one row per item with the count (most first) and its days (4 shown, "+N gün" shows the rest).
- Habits: logs per habit in the sprint dates (good: done and missed; bad: count).
- Odak süresi: focus time per person in the sprint dates and SP per focus hour ([focus.md](focus.md)). Hidden for a person who does not share focus stats.
