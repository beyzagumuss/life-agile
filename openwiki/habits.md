# Habits (good and bad)

A habit has a kind (`bad_habits.kind`, v15):

- **Bad** ("kötü alışkanlık"): something a person wants to do less, for example smoking. Lower is better.
- **Good** ("iyi alışkanlık"): something a person wants to do often, for example reading or a walk. More is better; days in a row make a streak.

A habit is not a task: it has no sprint and no default SP. Timed habit logs (good and bad) automatically assign SP from their duration (`shared/sp.ts`: 1–15 min → 0.5, 16–45 min → 1, 46–90 min → 2, 91–150 min → 3, 151–210 min → 4, > 210 min → 5) and update on resize unless manually overridden. Good-habit log SP counts toward real sprint SP; bad-habit log SP is excluded from real SP and tracked separately as opportunity-cost SP (`badHabitSp`, see [data-model.md](data-model.md#sp-rules)). A bad habit log has no done/missed mark; a good habit log can be planned and then marked (see [Planned good habits](#planned-good-habits)). Duties with a fixed time (for example work hours) stay recurring tasks ([recurring.md](recurring.md)). Both kinds use the same tables (`bad_habits`, `habit_logs`), routes and form; the kind only changes texts, colors, icons and stats. Moving a recurring task to a good habit is a manual step (no automatic data migration).

Code: `server/src/routes/habits.ts`, `server/src/domain/habits.ts`, `web/src/components/app/calendar/HabitLogForm.tsx`, `web/src/components/app/MotivationBanner.tsx`.

## Rules

- A habit (`bad_habits`) is a shared definition (name, color, kind, optional default SP, and `counter` flag in v23). People track it independently through `habit_members` (v19/v22), which stores each member's `target_period` (`day`, `week`, or `month`), `target_count`, `target_unit` (`count` for times per period, or `minutes` for duration per period), and `joined_date`.
- Counter habits (`bad_habits.counter = 1`) track per-log `quantity` (`habit_logs.quantity`, v23, default `1`), for example cigarettes smoked or glasses of water. Stats sum `quantity`, and the UI offers a quick `+1` button and an `Adet` stepper.
- Creating a habit adds the creator as a member. Another user can see active habits they do not track under "Diğer alışkanlıklar" and join with one click (`PUT /api/habits/:id/member`). A member can leave at any time (`DELETE /api/habits/:id/member`); past logs stay intact. Logging a habit for a user also adds them as a member if they are not one yet.
- Each member chooses their own target by count or hours: for example, user A can set "Kitap okuma" to 2 times per week or 3 hours per week while user B sets 3 times per week. Good habits default to daily (`day`, `1`, `count`); bad habits default to never (`day`, `0`, `count`) or an optional count/duration limit (e.g., max 2 hours per week).
- A log (`habit_logs`) is one time the habit happened: who did it (`user_id`, default the current user), date, optional `end_date`, optional start and end time, note, and a `status`. A bad habit log is a fact (`status` is always `done`). A good habit log can also be `planned` or `missed`.
- Timed logs support overnight and multi-day spans (`cleanSpan`, same rules as task parts and events): an end time at or before the start time (for example `23:00` → `01:00`) sets `end_date` to the next day. Duration stats (`logMinutes`) and auto-SP use the full span.
- A habit with logs is archived, not deleted (`DELETE /api/habits/:id` archives it). A habit without logs is deleted. An archived habit takes no new logs, its old logs still show on the calendar, and it leaves the dashboard.
- The Tekrarlayanlar page has two tabs, "İyi alışkanlıklar" and "Kötü alışkanlıklar" (`web/src/components/app/recurring/HabitsTab.tsx`). Each tab shows the current user's tracked habits with their personal target picker, member avatars, stats (`GET /api/habit-stats?userId=`), 8-week bars, quick log, leave, and archive buttons. Below that, "Diğer alışkanlıklar" lists active habits tracked by other people with a "Katıl" button. A form at the bottom adds a new habit with an initial target.

## Calendar

- Add a log from the add chooser (header "Ekle", or a click/drag on an empty slot): "İyi alışkanlık" or "Kötü alışkanlık". The form shows the 3 most-used habits of that kind for the chosen person (ranked by `logCounts` via `shared/habits.ts`, plus the currently selected habit if outside the top 3). When more than 3 habits exist, a `...` button opens a live predictive search input (Turkish diacritic-folding, prefix-first matching, keyboard navigation). A pill row below it has "Kim" (who did it), Zaman (the week ruler picker, see [calendar.md](calendar.md#date-and-time-pickers-ruler-family)) and, for good habits, Durum. Then a note. It can also add a new shared habit of that kind.
- A log shows like an event: habit color tint, a left edge (bad: dashed, with a warning icon; good: solid, with a check icon) and the photo of the person who did it. Logs without time sit in the all-day row.
- Logs can be dragged and resized. They are never a long band or a multi-day bar.
- Logs are not in the unmarked list and do not count as busy hours. A log with SP counts in the sprint SP of its person (planned unless missed, done when done).
- The person filter shows a person's own habit logs; "Ortak" hides them.

## Dashboard stats

`habitStats` (`server/src/domain/habits.ts`) per non-archived habit (`activeHabitStats` in `metrics.ts`). When filtered to one user (`userId`), only habits that user tracks in `habit_members` are included, using that user's `targetPeriod`, `targetCount`, and `joinedDate`. Logs after today are ignored. Weeks start on Monday; days are in `APP_TIMEZONE`.

| Stat | Definition |
|---|---|
| `thisWeek` | Logs from Monday of this week to today. |
| `lastWeek` | Logs in the previous Monday–Sunday week. |
| `lastWeekToDate` | Logs of last week from Monday to the same weekday as today. The week arrows compare `thisWeek` with this value, so a half week is not compared with a full week. |
| `thisWeekMinutes`, `lastWeekToDateMinutes` | Sum of log lengths (end − start; logs without both times count 0) in the same two periods. |
| `activeDays30` | Days with at least one log in the last 30 days. |
| `targetPeriod`, `targetCount` | Member's goal period (`day`, `week`, `month`) and target count. |
| `periodDone`, `periodMet` | Logs in the current period (today, this week, or this month) and whether the goal is met. |
| `streak` | Consecutive periods (`day`, `week`, or `month`) meeting the goal, up to the current or previous period. |
| `longestStreak90` | Longest run of consecutive periods meeting the goal in the recent window (90 days, 13 weeks, or 12 months). |
| `everLogged` | The habit has at least one log. |
| `last30` | Logs in the last 30 days (today included). |
| `weekly` | Log count of each of the last 8 weeks, oldest first. |
| `cleanDays` | Days since the last log (0 = logged today). Without logs: days since `joinedDate` (or habit creation), plus one. |
| `longestClean90` | Longest run of days without a log in the last 90 days, not before `joinedDate`. |
| `dailyFrom`, `daily` | Done logs per day from `dailyFrom` (the Monday 18 weeks back, `GRID_WEEKS`) to today, oldest first. |
| `startDate` | First counted day: `joinedDate` (or habit creation), or an earlier log. |
| `totalDone` | All done logs up to today. |
| `missedPeriods` | Past periods in the 90-day window (for `month`: the last 3 months) that missed the goal (good) or broke the limit (bad), not before `startDate`. |

Two panels, one card per habit (`HabitCard` in `web/src/components/app/HabitCards.tsx`). The card is a plain bordered box like the other panels: a dot in the habit's color, the name, the goal (or the members in the "Toplam" view), a mark on the right (good: a check when done today; bad: "Bugün temiz" or "Bugün kayıt var"), then a day grid and the numbers next to it (under it on narrow screens).

- Day grid (`DayGrid`): rows Pzt … Paz, the last 18 weeks, cells of 11 px. Each month is its own block of week columns with its name on top and a gap before the next month. A done day has a soft tone of the habit's color (the color mixed with the muted gray; a good habit with a daily goal: lighter when the goal is not full). Days before `startDate` are gray. Today has an inner frame. On a narrow screen the grid scrolls and opens at today.
- **İyi alışkanlıklar:** the period count (week or month goal), Seri (hover: record), Başlayalı (days since `startDate`), Toplam (`totalDone`), Boş geçen (daily goal) or Eksik kalan (week or month goal) (`missedPeriods`).
- **Kötü alışkanlıklar:** Temiz (hover: longest clean run in 90 days), Bu hafta (hover: last week to the same weekday), 30 gün, Sınır aşımı (`missedPeriods`, only with a limit).

The Tekrarlayanlar page shows the same grid and tiles (`HabitBody`) under each of my habits. In the "Toplam" view a habit with one member uses that member's goal; a habit with more members uses the default goal (good: once a day; bad: none).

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
- Calendar: a planned or missed good-habit log has a dashed outline until it is done. A planned log that has ended (or a past day) joins "İşaretlenmemiş", like task parts. Opening a planned good-habit log shows the top Yapıldı / Yapılmadı bar (`MarkButtons`, saved immediately); once marked done or missed, the top bar hides and the "Durum" pill (Planlı / Yapıldı / Yapılmadı) remains.
- Notifications: a timed planned log gets the task reminder before its start ([notifications.md](notifications.md)).
