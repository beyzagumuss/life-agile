# Bugün (experiment)

**Status: experiment.** A daily page to try out; it may be removed. It has no server code and no data of its own.

Page `/bugun` ("Bugün" in the menu, also in the mobile bottom bar). Code: `web/src/components/app/today/TodayPage.tsx`.

## What it shows

- **Motivation line:** one closable line from the person's habits, the same as on Takvim. See [habits.md](habits.md#motivation-line).
- **Header:** the date, "N iş · M işaretli · done SP / planned SP" for today (a task counts once), and the person filter.
- **Bugün (left):** everything placed on today: task parts on this day (also multi-day parts that cover it) and calendar events, sorted by time (all-day first). Each row has ✓ (yapıldı) and ✕ (yapılmadı); a click on the active one sets it back to planned (same marks as the calendar, see [calendar.md](calendar.md)). A click on the row opens the task or event in the detail panel.
- **Alabileceğin görevler (right):** open tasks of the running week (`isActiveWork`: not done, not cancelled, not a missed recurring copy) that have no part today. Sorted by priority, then due date, then tasks without a calendar part. Tasks with a due date of today or earlier come first in their own group.
- **"Bugüne al":** a task whose only part is planned on a later day gets that part moved to today (times kept); any other task gets a new all-day part for today. So "on today" always means "has a calendar part today", the same rule as the calendar.

Events and task parts come from the same sources as the calendar (`/api/calendar-events`, task parts in the store), so both pages always agree.

## Remove

1. Delete `web/src/components/app/today/` and `web/src/pages/bugun.astro`.
2. Remove the lines marked `EXPERIMENT` in `web/src/components/app/App.tsx` (PAGES), `web/src/components/app/AppShell.tsx` (NAV and MOBILE_MAIN) and `web/src/lib/strings.ts` (PAGE_LABEL).
3. Delete this page and its line in `index.md`.
