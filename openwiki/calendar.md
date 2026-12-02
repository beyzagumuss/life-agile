# Calendar: parts, events, marks, progress

Code: `server/src/domain/blocks.ts`, `server/src/domain/events.ts`, `server/src/routes/calendar.ts`, `web/src/components/app/calendar/`.

## Task parts (blocks)

- A task can have zero or more calendar parts in `task_blocks` (date, optional start/end, status).
- Example: homework in two sessions = one task with two parts.
- `tasks.date/start_time/end_time` are a cache of the earliest part (`syncTaskSchedule`). Do not write them directly. Sorting and old code read them.
- The old task API shape (`date/startTime/endTime` on task create or PATCH) still works for a task with zero or one part. With more parts it answers 409; use the part routes.
- Recurring occurrences always have exactly one part.
- Schema v2 migration created one part for every task that had a date (status `done` for done tasks).

## Adding items

- A click or drag on an empty slot opens the chooser (`SlotPanel`): new task, a part of an existing task, an event, or a bad habit log ([habits.md](habits.md)).
- Task, event and habit-log details open in the detail panel; the chooser itself is a small dialog.
- The "Ekle" button in the header opens the same chooser for the selected day (week view: today if shown, else Monday), without a time.

## Who

- Every calendar item shows its people with one soft person-color strip on the right edge (two colors for shared items). The category is the small dot before the title (no category border).
- Photo badges (uploaded photo, else Google photo, else initial) sit in the top-right corner when the item is at least 64 px wide (CSS container query). Narrow items show only the strip, so the title stays readable.
- Events show the same badges; there is no second attendee row.

## Long events and long task parts

Timed events and task parts of 8 hours or more (for example "İstanbul'dayım 00:15–23:59" or a 09:00–18:00 work day such as a recurring "mesai") are drawn as a background band over their hours, not as a column item (`LongBand`). Events: hatched band. Task parts: a soft band in the owner's color (shared: neutral) with an owner-color edge.

- Labels: each band has a title like a task item (title, then hours; photos top right when the lane is wide enough) at its start. When an item drawn over the band covers that place, the label moves down to the first free place in the band, 6 px below that item (`freeLabelMinute`), so labels never cover the text of other items. A click opens the item (a task opens with its part line for done / missed).
- Person lanes (`dayLanes`): on a day with bands, when a band and another person's item (or two people's bands) share hours, the column splits into one lane per person (ordered by user id). A person's bands and their own items that overlap a band sit in that person's lane, so someone's class never sits inside the other person's work day; a person's own task may sit inside their own band. Shared items and items outside band hours use the full column.
- Long items cannot be dragged or resized on the grid; edit them in their dialog.

## Multi-day items and holidays

- A task part or a one-off event can have `end_date` (inclusive, max 32 days). The week view draws an all-day one as one bar below the all-day row across its days (cut ends when it starts or ends outside the week); the day view shows it on each of its days. It counts as unmarked only after its last day.
- **Timed multi-day events** (events only, `cleanEventSpan` in `server/src/domain/events.ts`): start at `date + start_time`, end at `end_date + end_time`, for example "Cuma 19:00 → Cumartesi 23:30". The grid draws one piece per day (first day from the start to 24:00, middle days whole, last day from 00:00 to the end); a whole-day piece becomes a background band. Every piece shows the whole span ("Cum 19:00 → Cts 23:30"), opens the event on click, and cannot be dragged (edit it in the form). It counts once in "İşaretlenmemiş".
- **Overnight:** a one-day event whose end time is not after its start time ends the next day (21:00 → 01:00 is saved with `end_date` = next day).
- **Event form:** "Tüm gün" switch, then "Başlangıç" (day + time) and "Bitiş" (day + time). A later end day makes the event multi-day. Repeating events stay on one day.
- **Drag across days** (week view, desktop): dragging from a slot into a later day column opens the chooser with the span (Fri 19:00 → Sat 23:30). An event keeps both times; a new task becomes an all-day multi-day part (task parts keep times only on one day).
- Task parts over several days still have no times.
- Public holidays (`shared/holidays.ts`, `HOLIDAYS=TR` by default): fixed national days, Cumhuriyet Bayramı arifesi (half day), Ramazan Bayramı (3 days) and Kurban Bayramı (4 days) with their arife (half day). Bayram dates: a table for 2025–2030 (Diyanet), the Umm al-Qura calendar (Intl) for other years.

## Marks: done / missed

A part has status `planned`, `done` or `missed`. An event has the same three values (shown as Gerçekleşti / Gerçekleşmedi).

- A task with exactly one part follows the part:
  - part `done` → task `done`
  - part `missed` → task `missed_at` is set, task is not done
  - part back to `planned` → task back to `todo`, `missed_at` cleared
- Board status change on a one-part task updates the part too (`followTaskStatus`).
- A split task: marking a part done moves the task from `todo` to `in_progress`. The task is done only when a user marks it done.
- Past parts and events still `planned` are "işaretlenmemiş". The calendar highlights them and lists them for quick marking. Nothing is marked automatically during the sprint.
- Sprint close: recurring occurrences of the closed sprint that are not done get `missed_at`, and their planned parts become `missed`.

## Opening a part

Clicking a task part opens the task view directly (`openTask(taskId, { blockId })`). While that part is still planned, a top line "Bu parça" asks Yapıldı / Yapılmadı (rules above). After marking, the line goes away. The Takvim badge shows the result: one part = green (done) or red (missed) badge; several parts = one dot per part (green, red, gray). Undo is in the parts list of the Takvim badge: each part row has a fixed-width ✓ / ✕ toggle; a click on the active one sets the part back to planned. Progress (slider, %25/50/75, back to auto) and "Görevi tamamla" are in the task view's İlerleme property (shared `ProgressControl`, `web/src/components/app/TaskParts.tsx`).

## Progress

`computeProgress` (0–100), first rule that applies:

1. Task done → 100.
2. `progress_manual` set (user override in the task dialog) → that value.
3. Task has parts → done part minutes / all part minutes. A part without time or end counts as 60 minutes. Missed parts stay in the total.
4. Checklist → done items / all items.
5. Else 0.

## Events

- `calendar_events`: general events outside sprints (kind: `meet` buluşma, `guest` misafir, `out` dışarıda, `busy` meşgul, `other` diğer). Attendees: one or both users. Optional time.
- Events do not count in SP or metrics. The estimation step shows busy hours per person and the target suggestion uses them.
- Repeating events: `event_rules` (daily / weekdays / weekly mask, optional time, `start_date`). `GET /api/calendar-events?from&to` creates the missing occurrences in the range (only dates ≥ `start_date`; the unique index `(rule_id, occurrence_date)` stops duplicates).
- Editing one occurrence changes only that occurrence. Editing the rule updates future `planned` occurrences. Deleting the rule soft-deletes it and removes future planned occurrences; past ones stay.
- Busy hours of a user in a range = event minutes inside the range for events the user attends, status not `missed` (`eventMinutesIn`): timed events by their real span (a multi-day or overnight event is cut to the range), all-day days = 8 h each.

## Convert a task to recurring

`POST /api/tasks/:id/to-recurring` creates a rule from the task (title, description, category, assignees, SP as default SP) and the given schedule. If the task date matches the rule, the task becomes that day's occurrence. Then occurrences are generated for the active sprint (from today) and the groomed planned sprint. Otherwise the task stays a normal task.
