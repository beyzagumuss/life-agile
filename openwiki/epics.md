# Epics

An epic is a big goal that groups tasks, for example "Ev taşıma". Code: `server/src/routes/epics.ts`, `web/src/components/app/epics/EpicsPage.tsx`.

## Rules

- A task links to zero or one epic (`tasks.epic_id`). Tasks of any sprint (closed ones too) and of the backlog can link.
- Fields: title, description, color, status (`open` | `done`), `rank` (list order, new epics go last).
- A done epic is hidden from the task "Epik" picker. A task that already links to it keeps the link.
- Deleting an epic keeps its tasks. Their `epic_id` becomes NULL and each changed task is sent as `task.upsert`.
- Recurring occurrences and tasks made from retro actions get no epic.
- `epicId` changes are written to the task history.

## Progress

`GET /api/epics` returns each epic with counts over all its tasks, without cancelled tasks:
`taskCount`, `doneCount`, `totalSp`, `doneSp`. The bar shows SP when the tasks have SP, else the task count.

## UI

- Page "Epikler" (`/epikler`, a tab next to Backlog; see [architecture.md](architecture.md#navigation)): epic cards in a grid (progress bar, "Tamamlananlar" switch). A click opens the epic in the detail panel (`epics/EpicDetail.tsx`).
- The epic in the panel shows its tasks grouped Devam ediyor / Yapılacak / Tamamlandı / İptal. A task opens on top of the epic; the back arrow returns. "Görev ekle" opens the new-task form with this epic. `?epic=<id>` opens an epic on any page.
- The task view and the new-task form have an "Epik" badge (picker). Task cards show an epic chip; a click opens the epic.
- Bootstrap sends the epic list (without counts) for the pickers and chips. The Epikler page loads counts and tasks from the API and reloads them on task and epic events.
