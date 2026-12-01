# Bad habits

A bad habit ("kötü alışkanlık") is something a person wants to do less, for example smoking. It is not a task: it has no SP, no sprint and no done/missed mark. Code: `server/src/routes/habits.ts`, `server/src/domain/habits.ts`, `web/src/components/app/calendar/HabitLogForm.tsx`.

## Rules

- A habit (`bad_habits`) is shared by all users: a name and a color (for example one "Sigara" for both). `bad_habits.user_id` only records who created it.
- A log (`habit_logs`) is one time the habit happened: who did it (`user_id`, default the current user), date, optional start and end time, note. It is a fact, not a plan.
- An end time needs a start time and must be after it; otherwise the end time is dropped.
- A habit with logs is archived, not deleted (`DELETE /api/habits/:id` archives it). A habit without logs is deleted. An archived habit takes no new logs, its old logs still show on the calendar, and it leaves the dashboard.
- Settings ("Kötü alışkanlıklar") lists all habits: rename, color, archive, add.

## Calendar

- Add a log from the add chooser (header "Ekle", or a click/drag on an empty slot): "Kötü alışkanlık". The form has the habit, "Kim" (who did it), day, optional time and note. It can also add a new shared habit.
- A log shows like an event: habit color tint, a dashed left edge, a warning icon and the photo of the person who did it. Logs without time sit in the all-day row.
- Logs can be dragged and resized. They are never a long band or a multi-day bar.
- Logs are not in the unmarked list, do not count as busy hours and do not affect SP or sprint metrics.
- The person filter shows a person's own habit logs; "Ortak" hides them.

## Dashboard stats

`habitStats` (`server/src/domain/habits.ts`) per non-archived habit. Logs after today are ignored. Weeks start on Monday; days are in `APP_TIMEZONE`.

| Stat | Definition |
|---|---|
| `thisWeek` | Logs from Monday of this week to today. |
| `lastWeek` | Logs in the previous Monday–Sunday week. |
| `last30` | Logs in the last 30 days (today included). |
| `weekly` | Log count of each of the last 8 weeks, oldest first. |
| `cleanDays` | Days since the last log (0 = logged today). Without logs: days since the habit was added, plus one. |
| `longestClean90` | Longest run of days without a log in the last 90 days, not before the day the habit was added. |

The panel shows this week (with the change from last week: green when it drops), 30 days, clean days and an 8-week bar row. Lower is better.
