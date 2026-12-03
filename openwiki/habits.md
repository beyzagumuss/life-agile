# Habits (good and bad)

A habit has a kind (`bad_habits.kind`, v15):

- **Bad** ("kötü alışkanlık"): something a person wants to do less, for example smoking. Lower is better.
- **Good** ("iyi alışkanlık"): something a person wants to do often, for example reading or a walk. More is better; days in a row make a streak.

A habit is not a task: it has no sprint. A habit can have a default SP (the SP pill on its row in Tekrarlayanlar); each new log takes it, and the log form can change it. A log's SP counts for its person (see [data-model.md](data-model.md#sp-rules)). A bad habit log has no done/missed mark; a good habit log can be planned and then marked (see [Planned good habits](#planned-good-habits)). Duties with a fixed time (for example work hours) stay recurring tasks ([recurring.md](recurring.md)). Both kinds use the same tables (`bad_habits`, `habit_logs`), routes and form; the kind only changes texts, colors, icons and stats. Moving a recurring task to a good habit is a manual step (no automatic data migration).

Code: `server/src/routes/habits.ts`, `server/src/domain/habits.ts`, `web/src/components/app/calendar/HabitLogForm.tsx`, `web/src/components/app/MotivationBanner.tsx`.

## Rules

- A habit (`bad_habits`) is shared by all users: a name and a color (for example one "Sigara" for both). `bad_habits.user_id` only records who created it.
- A log (`habit_logs`) is one time the habit happened: who did it (`user_id`, default the current user), date, optional start and end time, note, and a `status`. A bad habit log is a fact (`status` is always `done`). A good habit log can also be `planned` or `missed`.
- An end time needs a start time and must be after it; otherwise the end time is dropped.
- A habit with logs is archived, not deleted (`DELETE /api/habits/:id` archives it). A habit without logs is deleted. An archived habit takes no new logs, its old logs still show on the calendar, and it leaves the dashboard.
- The Tekrarlayanlar page has two tabs, "İyi alışkanlıklar" and "Kötü alışkanlıklar" (`web/src/components/app/recurring/HabitsTab.tsx`). Each habit row shows the current user's stats (`GET /api/habit-stats?userId=`) and 8-week bars, and has rename, color, archive and a log button. Good habit: "Bugün yaptım" adds a log for today in one tap (disabled when today already has one). Bad habit: "Kaydet" opens the log form (time and note). A form at the bottom adds a habit of that kind.

## Calendar

- Add a log from the add chooser (header "Ekle", or a click/drag on an empty slot): "İyi alışkanlık" or "Kötü alışkanlık". The form lists only habits of that kind. A pill row below it has "Kim" (who did it), Zaman (the one-day ruler picker, see [calendar.md](calendar.md#date-and-time-pickers-ruler-family)) and, for good habits, Durum. Then a note. It can also add a new shared habit of that kind.
- A log shows like an event: habit color tint, a left edge (bad: dashed, with a warning icon; good: solid, with a check icon) and the photo of the person who did it. Logs without time sit in the all-day row.
- Logs can be dragged and resized. They are never a long band or a multi-day bar.
- Logs are not in the unmarked list and do not count as busy hours. A log with SP counts in the sprint SP of its person (planned unless missed, done when done).
- The person filter shows a person's own habit logs; "Ortak" hides them.

## Dashboard stats

`habitStats` (`server/src/domain/habits.ts`) per non-archived habit (`activeHabitStats` in `metrics.ts`). Logs after today are ignored. Weeks start on Monday; days are in `APP_TIMEZONE`.

| Stat | Definition |
|---|---|
| `thisWeek` | Logs from Monday of this week to today. |
| `lastWeek` | Logs in the previous Monday–Sunday week. |
| `lastWeekToDate` | Logs of last week from Monday to the same weekday as today. The week arrows compare `thisWeek` with this value, so a half week is not compared with a full week. |
| `thisWeekMinutes`, `lastWeekToDateMinutes` | Sum of log lengths (end − start; logs without both times count 0) in the same two periods. |
| `activeDays30` | Days with at least one log in the last 30 days. |
| `streak` | Days in a row with a log, up to today. When today has no log yet, the run up to yesterday still counts (`loggedToday` = false). |
| `longestStreak90` | Longest run of days in a row with a log in the last 90 days. |
| `everLogged` | The habit has at least one log. |
| `last30` | Logs in the last 30 days (today included). |
| `weekly` | Log count of each of the last 8 weeks, oldest first. |
| `cleanDays` | Days since the last log (0 = logged today). Without logs: days since the habit was added, plus one. |
| `longestClean90` | Longest run of days without a log in the last 90 days, not before the day the habit was added. |

Two panels:

- **İyi alışkanlıklar:** this week (arrow green when it rises), 30 days (active days), streak, record (longest streak in 90 days), 8-week bars.
- **Kötü alışkanlıklar:** this week (arrow green when it drops), 30 days, clean days, 8-week bars.

## Motivation line

`GET /api/motivation` returns lines from the current user's own logs (`motivationMessages`), best first. Only good news; an empty list shows nothing.

| Kind | Line (first rule that applies per habit) |
|---|---|
| Good | Streak ≥ 2 and logged today: "İyi gidiyorsun! N gündür X hiç bırakmadın." (+ "Bu senin en uzun serin." when N ≥ 3 is the 90-day record) |
| Good | Streak ≥ 2, not yet today: "X serin N gün. Bugün de yap, seriyi bozma." |
| Good | This week ≥ 2 and more than last week to date: "Bu hafta N kez X. … fazla." |
| Bad | Clean days ≥ 2 (only after a first log): "N gündür X yok. Harika gidiyorsun!" |
| Bad | Fewer minutes than last week to date: "Bu hafta X için sadece N saat. … %P daha az." |
| Bad | Fewer logs than last week to date: "Bu hafta X N kez. … daha az." |

Bugün and Takvim show the best line above the page as a closable info line (not a popup). The ✕ hides that line on this device (`localStorage` `la.motivationHidden`). The message id holds the count (`good-streak:<habit>:<days>`), so the next day or a new count shows a new line.

## Planned good habits

A good habit works like a task part with a mark: plan it ("18:00 spor"), then mark it done (✓) or missed (✕). "Bugün yaptım" is a done log, like a done task without a time.

- `habit_logs.status` (v16): `planned`, `done` (default, all old logs) or `missed`. POST and PATCH `/api/habit-logs` take `status`; a bad habit accepts only `done` (400 "only good habits can be planned").
- Stats and motivation lines count only `done` logs. A planned or missed log does not make a streak.
- Bugün and the day wizards show my good-habit logs of the day as items with ✓ / ✕, and list the habits I can still plan ([today.md](today.md)).
- Calendar: a planned or missed good-habit log has a dashed outline until it is done. A planned log that has ended (or a past day) joins "İşaretlenmemiş", like task parts. The log form has "Durum" (Planlı / Yapıldı / Yapılmadı) for good habits.
- Notifications: a timed planned log gets the task reminder before its start and "Yapıldı mı?" after its end ([notifications.md](notifications.md)).
