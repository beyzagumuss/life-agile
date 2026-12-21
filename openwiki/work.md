# İş add-on (work tracking)

The İş add-on lets a user track company work on its own page. Work tasks stay normal tasks: they are in the same sprint, the same calendar and the same SP counts.

## Switch

- `UiFeatures.work` in `user_ui_prefs.features_json` (v34). Default: off.
- The user sets it in Ayarlar > Özellikler or in the onboarding wizard ("İş takibi").
- The switch is per user. It changes only what this user sees.
- Off: the İş item, the İş page content, the "İş" choice in forms and the briefcase marks are hidden. No data changes. On again: all work flags are still there.

## Data

- `tasks.is_work`, `epics.is_work`, `recurring_rules.is_work` (v34, 0/1).
- A work task stays in its group (usually Kişisel). The flag does not change the sprint, SP, partner visibility or sync.
- A work epic is a **project**. Rules:
  - A new task in a work epic is a work task, unless the request sends `isWork: false`.
  - When an epic becomes a work epic, its tasks become work tasks (each one emits `task.upsert`).
  - When an epic stops being a work epic, its tasks keep their flag.
- A work recurring rule makes work occurrences. A rule edit copies the flag to future open occurrences (`syncFutureOccurrences`).
- `isWork` changes go to task history (`FIELDS` in `server/src/domain/history.ts`) and SSE like every task field.
- MCP: `list_tasks` takes an `isWork` filter; `create_task`, `update_task`, `create_epic` and `update_epic` take `isWork` ([mcp.md](mcp.md)).

## İş page (`/is`)

`WorkItemsPage` in `web/src/components/app/work/`. Three tabs (last tab in `localStorage` `la.workTab`):

| Tab | Content |
|---|---|
| Bu hafta | Summary (done tasks, done SP, focus time on work tasks in the active sprint) and the board with work tasks only (`BoardPage workOnly`), without the person/group view tabs and the "Gelecek tekrarlar" switch |
| Backlog | Work tasks in the backlog (`BacklogPage workOnly`), without the view tabs and the category filter |
| Projeler | Work epics with progress (`EpicsPage workOnly`) |

Bu hafta, Backlog and the summary show only work tasks assigned to the current user, in every group. The selected view (`state.view`) does not apply on the İş page.

- "İşe odak" adds the `work` segments of focus sessions whose `taskId` is a work task of the sprint (from `/api/focus/range`). Shown only when focus is on.
- A task made on the İş page starts as a work task.
- Each project card on Projeler shows the last open tasks (up to 3, then "+N görev daha") and a quick add field. Title + Enter makes a backlog work task in that project, assigned to the current user, without SP. The field stays focused for the next title.
- With the add-on off, `/is` shows a short note and a button that turns it on.

## Other screens

- Task view, new-task form and recurring rule form: an "İş" badge choice (`taskFields().work`).
- Epic form: "İş projesi" switch.
- Work tasks look different only while the add-on is on (`isWorkShown` and `WORK_NOTCH` in `common.tsx`). Every place uses the same mark: a 3 px amber notch on the left edge of calendar and Bugün time items (not on long routine bands), Board cards, the calendar side list and Backlog rows. On a Backlog row the notch takes the place of the owner color strip; the owner stays visible in the avatars.
  - A briefcase mark (`WorkMark`, `Look.work`) before the title or in the task meta line.
- Calendar, Bugün, Board, Backlog, planning and Dashboard show work tasks with all other tasks.
