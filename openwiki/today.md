# Bugün

A daily page and two day wizards. They have no server code and no data of their own (the motivation line uses `/api/motivation`).

Page `/bugun`: the "Bugün" tab of the Sprint group (see [architecture.md](architecture.md#navigation)). Code:
- `web/src/lib/day.ts`: `useDayData(date)`. Items of one day (task parts, events, good-habit logs), the tasks and good habits you can add, and the actions on them (mark, take a task, plan or log a habit, move a habit log).
- `web/src/components/app/today/DayTimeline.tsx`: list rows, the hour grid (`TimeView`), its drag and drop (`useDayDnd`) and the snapped ghost, for any date.
- `web/src/components/app/today/TodayPage.tsx`: the page. `DayWizard.tsx`: the wizards.

## What it shows

- **Motivation line:** one closable line from the person's habits, the same as on Takvim. See [habits.md](habits.md#motivation-line).
- **Header** (shared `PageToolbar`, same layout as Takvim): the date, "N iş · M işaretli · done SP / planned SP" for today (a task counts once), the Liste/Zaman switch, the person filter and "Ekle" (new task for today).
- **Zaman / Liste** (header switch, saved per device in `la.todayMode`; default Zaman):
  - **Liste:** one row per item, sorted by time (all-day first).
  - **Zaman:** all-day items on top, then an hour grid (`07:00–03:00` next morning by default, expanding earlier down to `03:00` when needed) with the timed items (`web/src/lib/visualDay.ts`). Late-night spillover items (`00:00–03:00` of the next day) appear in the shaded zone at the bottom of the grid while list view, counts, and backend dates stay on the real calendar day. Overlapping items share the width. Items of 8 hours or more are a dashed background band (like the calendar). A red line shows the time now. Items show ✓ / ✕ when there is room; a click opens the item.
  - **Drag and drop** (Zaman only, `@dnd-kit/core`; mouse: after 4 px, touch: press 250 ms): a task part or planned habit of today, a task from "Alabileceğin görevler" or a good habit from "Alışkanlıklar" onto the hour grid gets that start time today (snapped to 15 min; an item keeps its length, a new one gets 1 hour). A task whose only part is planned on a later day gets that part moved; any other task gets a new part. A good habit gets a planned log. Onto "Tüm gün" (shown as a drop zone while dragging): the item loses its time, a task gets an all-day part. Events and multi-day parts are not draggable.
  - **Snapped ghost:** over the hour grid the drag card is invisible and a ghost box shows on the grid at the snapped start and length, with the time range. The drop uses the same minute, so the item lands where the ghost is. Dashed quarter-hour lines show the snap steps. The invisible card stays in the DOM: its size is the drag rectangle that finds the drop zone.
- **Bugün (left):** everything placed on today: task parts on this day (also multi-day parts that cover it), calendar events and good-habit logs (planned, done or missed; dashed outline), sorted by time (all-day first). Each row has ✓ (yapıldı) and ✕ (yapılmadı); a click on the active one sets it back to planned (same marks as the calendar, see [calendar.md](calendar.md)). A click on the row opens the task or event in the detail panel.
- **Alabileceğin görevler (right):** open tasks of the running week (`isActiveWork`: not done, not cancelled, not a missed recurring copy) that have no part today. Responsibilities (`recurringRuleId != null`) with a planned calendar part are excluded. Sorted by priority, then due date, then tasks without a calendar part. Tasks with a due date of today or earlier come first in their own group.
- **Alışkanlıklar (right, under the tasks):** good habits without a log of mine today. "Planla" adds a planned log without a time; drag one onto the grid to plan it at a time. See [habits.md](habits.md#planned-good-habits).
- **"Bugüne al":** a task whose only part is planned on a later day gets that part moved to today (times kept); any other task gets a new all-day part for today. So "on today" always means "has a calendar part today", the same rule as the calendar.

Events, habit logs and task parts come from the same sources as the calendar (`/api/items` through `useCalendarItems`, task parts in the store), so both pages always agree.

## Day wizards

Two step-by-step dialogs (`DayWizard.tsx`, full screen on phones). Each step saves at once; the wizard only guides. "Geri" / "İleri" move between steps, and a click on a step name jumps to it.

Open them from the **Gün** button in the Sprint header (`WorkTabs.tsx`). It sets `?gun=sec`: a small dialog (`DayChoice`) asks **Günü planla** (today or tomorrow, chosen in the first step) or **Günü değerlendir**; after 18:00 the second one is marked. The choice sets `?gun=planla` or `?gun=degerlendir`; `WizardHost` in `AppShell.tsx` opens the wizard from that parameter on any page. Notification links open a wizard directly with the same parameter ([notifications.md](notifications.md)).

### Günü planla

| Step | What it does |
|---|---|
| Gün | Bugün or Yarın. After 18:00 the default is Yarın. |
| Görevler | The parts and events already on that day (a planned part can be removed from the day). "Sprintten ekle": open tasks (same list as "Alabileceğin görevler"); a click puts the task on that day with the "Bugüne al" rule. "Yeni görev": title and optional SP (a button opens the SP picker: 0, ½, 1–5); it makes a task in the sprint of that day (else the active sprint), assigned to me, with an all-day part on that day. |
| İyi alışkanlıklar | My planned habits of that day (✕ removes), and good habits to plan ("Planla": a planned log without a time). |
| Yerleştir | The hour grid of that day with the same drag and drop as Bugün. Shows how many items have no time; no time is allowed. |
| Bitti | Tasks, SP, habits, events; timed and untimed counts. |

### Günü değerlendir

| Step | What it does |
|---|---|
| Gün | Dün or Bugün (default Bugün). |
| Görevler | Every task part and event of that day with ✓ / ✕. "Başka ne yaptın?": a new task, done, with a done part on that day. |
| İyi alışkanlıklar | My planned habits with ✓ / ✕. Other good habits: "Yaptım" with an optional start and end time adds a done log. |
| Kötü alışkanlıklar | Each active bad habit with its logs of that day ("temiz" or "N kez"). "Yaptım" adds one log, with a time range or without a time; a log can be deleted. |
| Özet | Done, missed and unmarked counts, done SP / planned SP, good habits done, bad habit counts. |
