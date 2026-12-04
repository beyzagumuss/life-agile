import { Hono } from "hono";
import type { FocusRange, FocusSession, InterruptReason } from "../../../shared/types.ts";
import type { AppEnv } from "../auth/auth.ts";
import type { DB } from "../db/db.ts";
import { nowIso, tx } from "../db/db.ts";
import { activeRow, currentRound, lastTaskId, liveOf, loadSession, openSegment, sessionRow, settle } from "../db/focus.ts";
import { getTask } from "../db/repo.ts";
import { dayList, minutesLost, splitByDay } from "../domain/focus.ts";
import { addDays, localToUtc, today } from "../domain/time.ts";
import { broadcast } from "../realtime/hub.ts";
import { body, HttpError, idParam, logActivity, shortTitle, v, type C } from "./common.ts";

const REASONS: InterruptReason[] = ["phone", "person", "urgent", "other"];
const MAX_SPAN_MS = 16 * 3_600_000;

type Row = Record<string, any>;

export function emitFocus(userId: number, live: unknown, by: number | null, clientId: string | null): void {
  broadcast("focus.changed", { userId, live }, by, clientId);
}

function taskIdOrNull(db: DB, x: unknown): number | null {
  if (x === null || x === undefined) return null;
  const id = v.int(x, "taskId", 1, 1e12, false)!;
  if (!getTask(db, id)) throw new HttpError(400, "unknown task");
  return id;
}

function addSessionTask(db: DB, sessionId: number, taskId: number | null): void {
  if (taskId) db.prepare("INSERT OR IGNORE INTO focus_session_tasks (session_id, task_id) VALUES (?, ?)").run(sessionId, taskId);
}

function openWork(db: DB, s: FocusSession, roundId: number, taskId: number | null, at: string): void {
  db.prepare("INSERT INTO focus_segments (session_id, round_id, kind, started_at, task_id) VALUES (?, ?, 'work', ?, ?)").run(
    s.id,
    roundId,
    at,
    taskId,
  );
}

function closeOpen(db: DB, s: FocusSession, at: string): void {
  db.prepare("UPDATE focus_segments SET ended_at = ? WHERE session_id = ? AND ended_at IS NULL").run(at, s.id);
}

function setPhase(db: DB, s: FocusSession, phase: string | null, at: string): void {
  db.prepare("UPDATE focus_sessions SET phase = ?, updated_at = ? WHERE id = ?").run(phase, at, s.id);
}

function workMinutes(x: unknown): number {
  return v.int(x, "minutes", 1, 600, false)!;
}

function ownFinished(db: DB, c: C, id: number): Row {
  const r = sessionRow(db, id);
  if (!r || r.user_id !== c.get("user").id) throw new HttpError(404, "not found");
  if (r.status === "active") throw new HttpError(409, "session is running");
  return r;
}

function localSpan(b: Record<string, any>): { start: string; end: string } {
  const date = v.date(b.date, "date");
  const startTime = v.time(b.startTime, "startTime");
  const endTime = v.time(b.endTime, "endTime");
  if (!date || !startTime || !endTime) throw new HttpError(400, "date, startTime and endTime required");
  const start = localToUtc(date, startTime).getTime();
  let end = localToUtc(date, endTime).getTime();
  if (end <= start) end = localToUtc(addDays(date, 1), endTime).getTime();
  if (end - start > MAX_SPAN_MS) throw new HttpError(400, "a segment can last at most 16 hours");
  if (end > Date.now()) throw new HttpError(400, "a segment cannot end in the future");
  return { start: new Date(start).toISOString(), end: new Date(end).toISOString() };
}

function refreshBounds(db: DB, sessionId: number): void {
  db.prepare(
    `UPDATE focus_sessions SET
       started_at = coalesce((SELECT min(started_at) FROM focus_segments WHERE session_id = ?1), started_at),
       ended_at = coalesce((SELECT max(ended_at) FROM focus_segments WHERE session_id = ?1), ended_at),
       updated_at = ?2
     WHERE id = ?1`,
  ).run(sessionId, nowIso());
}

export function focusRoutes(db: DB): Hono<AppEnv> {
  const app = new Hono<AppEnv>();

  const me = (c: C) => c.get("user").id;
  const current = (c: C): FocusSession => {
    settle(db, me(c));
    const r = activeRow(db, me(c));
    if (!r) throw new HttpError(404, "no running session");
    return loadSession(db, r);
  };
  const changed = (c: C) => {
    const live = liveOf(db, me(c));
    emitFocus(me(c), live, me(c), c.get("clientId"));
    const r = activeRow(db, me(c));
    return r ? loadSession(db, r) : null;
  };

  app.get("/focus/current", (c) => {
    const moved = settle(db, me(c));
    if (moved) emitFocus(me(c), liveOf(db, me(c)), me(c), null);
    const r = activeRow(db, me(c));
    return c.json(r ? loadSession(db, r) : null);
  });

  app.post("/focus/start", async (c) => {
    const b = await body(c);
    if (activeRow(db, me(c))) throw new HttpError(409, "a session is already running");
    const mode = b.mode === "timed" ? "timed" : b.mode === "open" || b.mode === undefined ? "open" : null;
    if (!mode) throw new HttpError(400, "mode must be open or timed");
    const workMin = mode === "timed" ? workMinutes(b.workMin) : null;
    const taskIds = b.taskIds === undefined ? [] : v.ids(b.taskIds, "taskIds");
    for (const id of taskIds) if (!getTask(db, id)) throw new HttpError(400, "unknown task");
    const activeTaskId = b.activeTaskId === undefined ? (taskIds[0] ?? null) : taskIdOrNull(db, b.activeTaskId);
    const note = b.note === undefined ? "" : v.str(b.note, "note", 2000);
    let blockId: number | null = null;
    if (b.blockId !== undefined && b.blockId !== null) {
      blockId = v.int(b.blockId, "blockId", 1, 1e12, false)!;
      if (!db.prepare("SELECT 1 FROM task_blocks WHERE id = ?").get(blockId)) throw new HttpError(400, "unknown block");
    }
    const at = nowIso();
    const id = tx(db, () => {
      const res = db
        .prepare(
          "INSERT INTO focus_sessions (user_id, mode, phase, started_at, last_confirmed_at, block_id, note) VALUES (?, ?, 'work', ?, ?, ?, ?)",
        )
        .run(me(c), mode, at, at, blockId, note);
      const sid = Number(res.lastInsertRowid);
      const round = db.prepare("INSERT INTO focus_rounds (session_id, idx, work_min) VALUES (?, 0, ?)").run(sid, workMin);
      for (const t of taskIds) addSessionTask(db, sid, t);
      addSessionTask(db, sid, activeTaskId);
      db.prepare("INSERT INTO focus_segments (session_id, round_id, kind, started_at, task_id) VALUES (?, ?, 'work', ?, ?)").run(
        sid,
        Number(round.lastInsertRowid),
        at,
        activeTaskId,
      );
      return sid;
    });
    const task = activeTaskId ? getTask(db, activeTaskId) : null;
    logActivity(db, c, "focus.start", "focus", id, task ? `"${shortTitle(task)}" için odak oturumu başlattı` : "odak oturumu başlattı");
    return c.json(changed(c), 201);
  });

  app.post("/focus/current/switch", async (c) => {
    const b = await body(c);
    const s = current(c);
    if (s.phase !== "work") throw new HttpError(409, "switch only while working");
    const taskId = taskIdOrNull(db, b.taskId);
    const open = openSegment(s);
    if (open?.taskId === taskId) return c.json(s);
    const at = nowIso();
    tx(db, () => {
      closeOpen(db, s, at);
      addSessionTask(db, s.id, taskId);
      openWork(db, s, currentRound(s).id, taskId, at);
    });
    return c.json(changed(c));
  });

  app.post("/focus/current/tasks", async (c) => {
    const b = await body(c);
    const s = current(c);
    addSessionTask(db, s.id, taskIdOrNull(db, b.taskId));
    return c.json(changed(c));
  });

  app.delete("/focus/current/tasks/:taskId", (c) => {
    const s = current(c);
    db.prepare("DELETE FROM focus_session_tasks WHERE session_id = ? AND task_id = ?").run(s.id, idParam(c, "taskId"));
    return c.json(changed(c));
  });

  app.post("/focus/current/interrupt", async (c) => {
    const b = await body(c);
    const s = current(c);
    if (s.phase !== "work") throw new HttpError(409, "interrupt only while working");
    const reason = b.reason as InterruptReason;
    if (!REASONS.includes(reason)) throw new HttpError(400, "bad reason");
    const note = b.note ? v.str(b.note, "note", 500) : null;
    const at = nowIso();
    tx(db, () => {
      closeOpen(db, s, at);
      db.prepare(
        "INSERT INTO focus_segments (session_id, round_id, kind, started_at, reason, note) VALUES (?, ?, 'interruption', ?, ?, ?)",
      ).run(s.id, currentRound(s).id, at, reason, note);
      setPhase(db, s, "interrupted", at);
    });
    return c.json(changed(c));
  });

  app.post("/focus/current/resume", async (c) => {
    const b = await body(c);
    const s = current(c);
    if (s.phase !== "interrupted") throw new HttpError(409, "not interrupted");
    const open = openSegment(s);
    const at = nowIso();
    const round = currentRound(s);
    tx(db, () => {
      closeOpen(db, s, at);
      if (b.extend === true && s.mode === "timed" && open) {
        const lost = minutesLost(Date.parse(at) - Date.parse(open.startedAt));
        db.prepare("UPDATE focus_rounds SET extra_min = extra_min + ? WHERE id = ?").run(lost, round.id);
      }
      openWork(db, s, round.id, lastTaskId(s), at);
      setPhase(db, s, "work", at);
      db.prepare("UPDATE focus_sessions SET last_confirmed_at = ? WHERE id = ?").run(at, s.id);
    });
    return c.json(changed(c));
  });

  app.post("/focus/current/stop", (c) => {
    const s = current(c);
    if (s.phase === "review") return c.json(s);
    const at = nowIso();
    tx(db, () => {
      closeOpen(db, s, at);
      setPhase(db, s, "review", at);
    });
    return c.json(changed(c));
  });

  app.post("/focus/current/extend", async (c) => {
    const b = await body(c);
    const s = current(c);
    if (s.mode !== "timed") throw new HttpError(409, "only a timed session can be extended");
    if (s.phase !== "work" && s.phase !== "review") throw new HttpError(409, "extend only while working or in review");
    const minutes = v.int(b.minutes, "minutes", 1, 240, false)!;
    const at = nowIso();
    const round = currentRound(s);
    tx(db, () => {
      db.prepare("UPDATE focus_rounds SET extra_min = extra_min + ? WHERE id = ?").run(minutes, round.id);
      if (s.phase === "review") {
        openWork(db, s, round.id, lastTaskId(s), at);
        setPhase(db, s, "work", at);
      }
    });
    return c.json(changed(c));
  });

  app.post("/focus/current/finish", async (c) => {
    const b = await body(c);
    const s = current(c);
    const note = b.note === undefined || b.note === null ? "" : v.str(b.note, "note", 2000);
    const results: { taskId: number; outcome: "done" | "progress"; note: string | null }[] = [];
    if (b.results !== undefined) {
      if (!Array.isArray(b.results)) throw new HttpError(400, "results must be a list");
      for (const r of b.results) {
        const taskId = taskIdOrNull(db, r?.taskId);
        if (!taskId) throw new HttpError(400, "result needs a task");
        if (r.outcome !== "done" && r.outcome !== "progress") throw new HttpError(400, "outcome must be done or progress");
        results.push({ taskId, outcome: r.outcome, note: r.note ? v.str(r.note, "note", 500) : null });
      }
    }
    if (!note && results.length === 0) throw new HttpError(400, "write what you did in this block");
    const lostMin = b.lostMin === undefined ? 0 : v.int(b.lostMin, "lostMin", 0, 600, false)!;
    const overtimeMin = b.overtimeMin === undefined ? 0 : v.int(b.overtimeMin, "overtimeMin", 0, 600, false)!;
    const at = nowIso();
    const round = currentRound(s);
    tx(db, () => {
      closeOpen(db, s, at);
      if (overtimeMin > 0) {
        const fresh = loadSession(db, sessionRow(db, s.id)!);
        const work = fresh.segments.filter((x) => x.kind === "work");
        const last = work[work.length - 1];
        if (last?.endedAt) {
          const end = Math.min(Date.parse(last.endedAt) + overtimeMin * 60_000, Date.parse(at));
          const later = fresh.segments.some((x) => x.id !== last.id && Date.parse(x.startedAt) >= Date.parse(last.endedAt!));
          if (!later) db.prepare("UPDATE focus_segments SET ended_at = ? WHERE id = ?").run(new Date(end).toISOString(), last.id);
        }
      }
      db.prepare("UPDATE focus_rounds SET note = ?, lost_min = lost_min + ? WHERE id = ?").run(note || null, lostMin, round.id);
      for (const r of results) {
        addSessionTask(db, s.id, r.taskId);
        db.prepare("INSERT OR REPLACE INTO focus_task_results (round_id, task_id, outcome, note) VALUES (?, ?, ?, ?)").run(
          round.id,
          r.taskId,
          r.outcome,
          r.note,
        );
      }
      db.prepare("UPDATE focus_sessions SET status = 'finished', phase = NULL, ended_at = ?, updated_at = ? WHERE id = ?").run(
        at,
        at,
        s.id,
      );
      refreshBounds(db, s.id);
    });
    const done = loadSession(db, sessionRow(db, s.id)!);
    logActivity(db, c, "focus.finish", "focus", s.id, `${Math.round(done.workMs / 60_000)} dk odaklandı`);
    emitFocus(me(c), null, me(c), c.get("clientId"));
    return c.json(done);
  });

  app.post("/focus/current/cancel", async (c) => {
    const b = await body(c);
    const s = current(c);
    const reason = v.str(b.reason ?? "", "reason", 500);
    if (!reason) throw new HttpError(400, "reason required");
    const at = nowIso();
    tx(db, () => {
      closeOpen(db, s, at);
      db.prepare(
        "UPDATE focus_sessions SET status = 'cancelled', phase = NULL, cancel_reason = ?, ended_at = ?, updated_at = ? WHERE id = ?",
      ).run(reason, at, at, s.id);
    });
    logActivity(db, c, "focus.cancel", "focus", s.id, "odak oturumunu iptal etti");
    emitFocus(me(c), null, me(c), c.get("clientId"));
    return c.json(loadSession(db, sessionRow(db, s.id)!));
  });

  app.get("/focus/range", (c) => {
    const from = v.date(c.req.query("from"), "from") ?? today();
    const to = v.date(c.req.query("to"), "to") ?? from;
    if (to < from) throw new HttpError(400, "to before from");
    if (Date.parse(to) - Date.parse(from) > 62 * 86_400_000) throw new HttpError(400, "range too long");
    settle(db, me(c));
    const startIso = localToUtc(from, "00:00").toISOString();
    const endIso = localToUtc(addDays(to, 1), "00:00").toISOString();
    const rows = db
      .prepare(
        `SELECT * FROM focus_sessions WHERE user_id = ? AND started_at < ? AND (ended_at IS NULL OR ended_at >= ?)
         ORDER BY started_at`,
      )
      .all(me(c), endIso, startIso) as Row[];
    const now = Date.now();
    const sessions = rows.map((r) => loadSession(db, r, now));
    const byDay = splitByDay(
      sessions.flatMap((s) => s.segments),
      now,
    );
    for (const s of sessions)
      for (const round of s.rounds) {
        if (!round.lostMin) continue;
        const work = s.segments.filter((x) => x.kind === "work" && x.roundId === round.id);
        const last = work[work.length - 1];
        if (!last) continue;
        const day = today(new Date(last.endedAt ?? now));
        const t = byDay.get(day);
        if (t) t.workMs = Math.max(0, t.workMs - round.lostMin * 60_000);
      }
    const out: FocusRange = { days: dayList(byDay, from, to), sessions };
    return c.json(out);
  });

  app.post("/focus/sessions", async (c) => {
    const b = await body(c);
    const { start, end } = localSpan(b);
    const taskId = taskIdOrNull(db, b.taskId);
    const note = b.note ? v.str(b.note, "note", 2000) : null;
    const id = tx(db, () => {
      const res = db
        .prepare("INSERT INTO focus_sessions (user_id, mode, status, started_at, ended_at) VALUES (?, 'open', 'finished', ?, ?)")
        .run(me(c), start, end);
      const sid = Number(res.lastInsertRowid);
      const round = db.prepare("INSERT INTO focus_rounds (session_id, idx, note) VALUES (?, 0, ?)").run(sid, note);
      db.prepare("INSERT INTO focus_segments (session_id, round_id, kind, started_at, ended_at, task_id) VALUES (?, ?, 'work', ?, ?, ?)").run(
        sid,
        Number(round.lastInsertRowid),
        start,
        end,
        taskId,
      );
      addSessionTask(db, sid, taskId);
      return sid;
    });
    logActivity(db, c, "focus.add", "focus", id, "çalışma süresi ekledi");
    emitFocus(me(c), liveOf(db, me(c)), me(c), c.get("clientId"));
    return c.json(loadSession(db, sessionRow(db, id)!), 201);
  });

  app.patch("/focus/segments/:id", async (c) => {
    const id = idParam(c);
    const seg = db.prepare("SELECT * FROM focus_segments WHERE id = ?").get(id) as Row | undefined;
    if (!seg) throw new HttpError(404, "not found");
    ownFinished(db, c, seg.session_id);
    const b = await body(c);
    tx(db, () => {
      if ("date" in b || "startTime" in b || "endTime" in b) {
        const { start, end } = localSpan(b);
        db.prepare("UPDATE focus_segments SET started_at = ?, ended_at = ? WHERE id = ?").run(start, end, id);
      }
      if ("taskId" in b) {
        if (seg.kind !== "work") throw new HttpError(400, "only work time has a task");
        const taskId = taskIdOrNull(db, b.taskId);
        db.prepare("UPDATE focus_segments SET task_id = ? WHERE id = ?").run(taskId, id);
        addSessionTask(db, seg.session_id, taskId);
      }
      refreshBounds(db, seg.session_id);
    });
    emitFocus(me(c), liveOf(db, me(c)), me(c), c.get("clientId"));
    return c.json(loadSession(db, sessionRow(db, seg.session_id)!));
  });

  app.delete("/focus/segments/:id", (c) => {
    const id = idParam(c);
    const seg = db.prepare("SELECT * FROM focus_segments WHERE id = ?").get(id) as Row | undefined;
    if (!seg) throw new HttpError(404, "not found");
    ownFinished(db, c, seg.session_id);
    const left = (db.prepare("SELECT count(*) AS n FROM focus_segments WHERE session_id = ?").get(seg.session_id) as Row).n;
    if (left <= 1) throw new HttpError(409, "delete the session instead");
    tx(db, () => {
      db.prepare("DELETE FROM focus_segments WHERE id = ?").run(id);
      refreshBounds(db, seg.session_id);
    });
    emitFocus(me(c), liveOf(db, me(c)), me(c), c.get("clientId"));
    return c.json(loadSession(db, sessionRow(db, seg.session_id)!));
  });

  app.patch("/focus/rounds/:id", async (c) => {
    const id = idParam(c);
    const round = db.prepare("SELECT * FROM focus_rounds WHERE id = ?").get(id) as Row | undefined;
    if (!round) throw new HttpError(404, "not found");
    ownFinished(db, c, round.session_id);
    const b = await body(c);
    if ("note" in b) db.prepare("UPDATE focus_rounds SET note = ? WHERE id = ?").run(v.str(b.note ?? "", "note", 2000) || null, id);
    if ("lostMin" in b) db.prepare("UPDATE focus_rounds SET lost_min = ? WHERE id = ?").run(v.int(b.lostMin, "lostMin", 0, 600, false), id);
    emitFocus(me(c), liveOf(db, me(c)), me(c), c.get("clientId"));
    return c.json(loadSession(db, sessionRow(db, round.session_id)!));
  });

  app.delete("/focus/sessions/:id", (c) => {
    const id = idParam(c);
    ownFinished(db, c, id);
    db.prepare("DELETE FROM focus_sessions WHERE id = ?").run(id);
    logActivity(db, c, "focus.delete", "focus", id, "bir çalışma kaydını sildi");
    emitFocus(me(c), liveOf(db, me(c)), me(c), c.get("clientId"));
    return c.json({ ok: true });
  });

  return app;
}

