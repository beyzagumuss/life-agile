# Bugün

A daily page. It has no server code and no data of its own (the motivation line uses `/api/motivation`).

Page `/bugun`: the "Bugün" tab of the Sprint group (see [architecture.md](architecture.md#navigation)). Code: `web/src/components/app/today/TodayPage.tsx`.

## What it shows

- **Motivation line:** one closable line from the person's habits, the same as on Takvim. See [habits.md](habits.md#motivation-line).
- **Header:** the date, "N iş · M işaretli · done SP / planned SP" for today (a task counts once), and the person filter.
- **Zaman / Liste** (header switch, saved per device in `la.todayMode`; default Zaman):
  - **Liste:** one row per item, sorted by time (all-day first).
  - **Zaman:** all-day items on top, then an hour grid (07–23 at least, wider when an item is outside) with the timed items. Overlapping items share the width. Items of 8 hours or more are a dashed background band (like the calendar). A red line shows the time now. Items show ✓ / ✕ when there is room; a click opens the item.
  - **Drag and drop** (Zaman only, `@dnd-kit/core`; mouse: after 4 px, touch: press 250 ms): a task part of today or a task from "Alabileceğin görevler" onto the hour grid gets that start time today (snapped to 15 min; a part keeps its length, a task gets 1 hour). A task whose only part is planned on a later day gets that part moved; any other task gets a new part. Onto "Tüm gün" (shown as a drop zone while dragging): the part loses its time, a task gets an all-day part. The drag box shows the new time. Events and multi-day parts are not draggable.
- **Bugün (left):** everything placed on today: task parts on this day (also multi-day parts that cover it) and calendar events, sorted by time (all-day first). Each row has ✓ (yapıldı) and ✕ (yapılmadı); a click on the active one sets it back to planned (same marks as the calendar, see [calendar.md](calendar.md)). A click on the row opens the task or event in the detail panel.
- **Alabileceğin görevler (right):** open tasks of the running week (`isActiveWork`: not done, not cancelled, not a missed recurring copy) that have no part today. Sorted by priority, then due date, then tasks without a calendar part. Tasks with a due date of today or earlier come first in their own group.
- **"Bugüne al":** a task whose only part is planned on a later day gets that part moved to today (times kept); any other task gets a new all-day part for today. So "on today" always means "has a calendar part today", the same rule as the calendar.

Events and task parts come from the same sources as the calendar (`/api/calendar-events`, task parts in the store), so both pages always agree.
