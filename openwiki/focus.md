# Focus sessions (time tracking)

Code: `server/src/routes/focus.ts`, `server/src/db/focus.ts`, `server/src/domain/focus.ts` (tests: `server/test/focus.test.ts`), `web/src/components/app/focus/`, `web/src/lib/focus.ts`.

A focus session records the real working time. Calendar parts are the plan; focus sessions are what happened. The two do not change each other.

## Status

Phase 1 is done: sessions, task switch, interruptions, the mandatory block review, the "Zaman" page and the edits. Later phases:

- Phase 2: rhythm (several rounds with breaks), "Arada ne yaptın?" with break kinds, personal break suggestions and the habit link, push notifications, check points for open-ended sessions, the partner's status in the header.
- Phase 3: calendar bar of the real time, start a session from a planned part.
- Phase 4: focus analysis (share switch in settings, default off) and hours in the sprint report (SP per hour).

The schema (migration 20) already has the tables of all phases.

## Session

- One active session per user (unique index on `user_id` where `status = 'active'`). A second start answers 409.
- Two modes:
  - `open`: counts until the user stops it.
  - `timed`: one block of `workMin` minutes.
- A task is optional. The start can name several tasks (`taskIds`); the first one is the active task.
- Status: `active`, `finished`, `cancelled` (needs a reason), `auto_stopped` (phase 2).
- Phase of an active session: `work`, `interrupted`, `review` (`break` is phase 2).

## Rounds and segments

- `focus_rounds`: the plan of each round (`work_min`, `break_min`), the minutes added (`extra_min`), the minutes the user reports as lost afterwards (`lost_min`) and the block note ("Bu blokta ne yaptın?"). Phase 1 uses one round.
- `focus_segments`: the real time slices. `kind` is `work`, `break` or `interruption`. A work segment has the active task; an interruption has a reason (`phone`, `person`, `urgent`, `other`) and an optional note.
- Work time = sum of the work segments − `lost_min` of each round. Breaks and interruptions are counted on their own and never as work.
- Task switch closes the open work segment and opens a new one with the new task. Time per task comes only from these switches; the app does not guess.

## Flow

1. Start (`open` or `timed`). A work segment opens.
2. "Kesinti": the work segment closes and an interruption segment opens. "Devam": a new work segment opens with the last task. In a timed block, an interruption of one minute or more asks "Kaybedilen X dk'yı bloğa ekleyelim mi?"; yes adds the minutes to `extra_min`.
3. A timed block closes at its planned end (`work_min + extra_min` of work in the round): the work segment ends at that exact moment and the phase becomes `review`. The check runs on every focus request and on the scheduler tick (every 60 s).
4. "Bitir" (any mode) closes the open segment and sets `review`.
5. Review (mandatory): the dialog opens by itself. To finish, the user gives a result for at least one task or a short note. Results: `done` (the client sets the task to "Tamamlandı") or `progress` (the client moves a "Yapılacak" task to "Devam ediyor"). Also: "X dk kesinti oldu" (`lost_min`) and, for a timed block, "X dk daha çalıştım" (extends the last work segment, never past now). A timed block can take "+10 / +15 / +25 dk" from the review; work goes on.
6. "İptal et" asks for a reason. The session stays in the list with the mark and the reason.

## Zaman page (`/zaman`)

- Start button and "Elle ekle" (a finished session with one work segment, for a forgotten timer; date and times use `WhenFields`; at most 16 hours, not in the future).
- Week bars of work time, week total, days with sessions (and today), newest first.
- Per session: time range, mode, status, tasks with result and time, notes, interruptions.
- "Düzenle" (finished and cancelled sessions): change the time or the task of a segment, delete a segment (not the last one), change the note, delete the session.
- A session that crosses local midnight counts on both days (`splitByDay`, app time zone).

## Widget

- Sidebar card: phase, clock (time left for a timed block, else work time), task, "Kesinti" / "Devam", "Bitir", task switch. Collapsed sidebar: an icon with a phase dot and a popover.
- Phones: a bar above the bottom navigation while a session runs.
- Task view: "Odaklan" starts a session with the task; during another task "Bu göreve geç"; on the active task the live clock.

## Realtime

Every change broadcasts `focus.changed` `{userId, live}` (`live` is `FocusLive` or `null`). The bootstrap has `focus: FocusLive[]` (all running sessions). The client computes the clock from `live.workMs` at `live.at`.
