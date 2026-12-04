import type { FocusLive, FocusRound, FocusSegment, FocusSession } from "../../../shared/types.ts";
import { blockEnd, roundWorkMs, totals } from "../domain/focus.ts";
import type { DB } from "./db.ts";

type Row = Record<string, any>;

export function mapSegment(r: Row): FocusSegment {
  return {
    id: r.id,
    roundId: r.round_id,
    kind: r.kind,
    startedAt: r.started_at,
    endedAt: r.ended_at,
    taskId: r.task_id,
    reason: r.reason,
    breakCategory: r.break_category,
    breakActivityId: r.break_activity_id,
    note: r.note,
  };
}

function segmentsOf(db: DB, sessionId: number): FocusSegment[] {
  return (db.prepare("SELECT * FROM focus_segments WHERE session_id = ? ORDER BY started_at, id").all(sessionId) as Row[]).map(mapSegment);
}

function roundsOf(db: DB, sessionId: number): FocusRound[] {
  const rows = db.prepare("SELECT * FROM focus_rounds WHERE session_id = ? ORDER BY idx").all(sessionId) as Row[];
  const results = db
    .prepare("SELECT r.* FROM focus_task_results r JOIN focus_rounds o ON o.id = r.round_id WHERE o.session_id = ?")
    .all(sessionId) as Row[];
  return rows.map((r) => ({
    id: r.id,
    idx: r.idx,
    workMin: r.work_min,
    breakMin: r.break_min,
    extraMin: r.extra_min,
    lostMin: r.lost_min,
    note: r.note,
    results: results.filter((x) => x.round_id === r.id).map((x) => ({ taskId: x.task_id, outcome: x.outcome, note: x.note })),
  }));
}

export function sessionRow(db: DB, id: number): Row | undefined {
  return db.prepare("SELECT * FROM focus_sessions WHERE id = ?").get(id) as Row | undefined;
}

export function activeRow(db: DB, userId: number): Row | undefined {
  return db.prepare("SELECT * FROM focus_sessions WHERE user_id = ? AND status = 'active'").get(userId) as Row | undefined;
}

export function loadSession(db: DB, r: Row, now = Date.now()): FocusSession {
  const segments = segmentsOf(db, r.id);
  const rounds = roundsOf(db, r.id);
  const lost = rounds.reduce((s, x) => s + x.lostMin, 0);
  const t = totals(segments, lost, now);
  const taskIds = (db.prepare("SELECT task_id FROM focus_session_tasks WHERE session_id = ? ORDER BY rowid").all(r.id) as Row[]).map(
    (x) => x.task_id,
  );
  return {
    id: r.id,
    userId: r.user_id,
    mode: r.mode,
    status: r.status,
    phase: r.phase,
    startedAt: r.started_at,
    endedAt: r.ended_at,
    expectedMin: r.expected_min,
    blockId: r.block_id,
    cancelReason: r.cancel_reason,
    note: r.note,
    taskIds,
    rounds,
    segments,
    ...t,
  };
}

export function currentRound(s: FocusSession): FocusRound {
  return s.rounds[s.rounds.length - 1];
}

export function openSegment(s: FocusSession): FocusSegment | undefined {
  return s.segments.find((x) => x.endedAt === null);
}

export function lastTaskId(s: FocusSession): number | null {
  const work = s.segments.filter((x) => x.kind === "work");
  return work.length ? work[work.length - 1].taskId : null;
}

export function liveOf(db: DB, userId: number, now = Date.now()): FocusLive | null {
  const r = activeRow(db, userId);
  if (!r) return null;
  const s = loadSession(db, r, now);
  const open = openSegment(s);
  const round = currentRound(s);
  const last = s.segments[s.segments.length - 1];
  let blockEndsAt: string | null = null;
  if (s.mode === "timed" && open?.kind === "work" && round.workMin !== null) {
    const closed = roundWorkMs(
      s.segments.filter((x) => x.endedAt !== null),
      round.id,
      now,
    );
    blockEndsAt = new Date(blockEnd(round.workMin + round.extraMin, closed, open.startedAt)).toISOString();
  }
  return {
    userId,
    sessionId: s.id,
    mode: s.mode,
    phase: s.phase!,
    startedAt: s.startedAt,
    taskId: open?.kind === "work" ? open.taskId : lastTaskId(s),
    phaseStartedAt: open?.startedAt ?? last?.endedAt ?? s.startedAt,
    blockEndsAt,
    workMs: s.workMs,
    at: new Date(now).toISOString(),
  };
}

export function listLive(db: DB, now = Date.now()): FocusLive[] {
  const users = db.prepare("SELECT user_id FROM focus_sessions WHERE status = 'active'").all() as Row[];
  return users.map((u) => liveOf(db, u.user_id, now)).filter((x): x is FocusLive => x !== null);
}

export function settle(db: DB, userId: number, now = Date.now()): boolean {
  const r = activeRow(db, userId);
  if (!r || r.mode !== "timed" || r.phase !== "work") return false;
  const s = loadSession(db, r, now);
  const open = openSegment(s);
  const round = currentRound(s);
  if (!open || open.kind !== "work" || round.workMin === null) return false;
  const closed = roundWorkMs(
    s.segments.filter((x) => x.endedAt !== null),
    round.id,
    now,
  );
  const end = blockEnd(round.workMin + round.extraMin, closed, open.startedAt);
  if (end > now) return false;
  const iso = new Date(end).toISOString();
  db.prepare("UPDATE focus_segments SET ended_at = ? WHERE id = ?").run(iso, open.id);
  db.prepare("UPDATE focus_sessions SET phase = 'review', updated_at = ? WHERE id = ?").run(new Date(now).toISOString(), r.id);
  return true;
}

export function settleAll(db: DB, now = Date.now()): number[] {
  const users = db.prepare("SELECT user_id FROM focus_sessions WHERE status = 'active' AND mode = 'timed' AND phase = 'work'").all() as Row[];
  return users.map((u) => u.user_id as number).filter((id) => settle(db, id, now));
}
