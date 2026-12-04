import assert from "node:assert/strict";
import { test } from "node:test";
import { blockEnd, dayList, minutesLost, roundWorkMs, splitByDay, totals, type SpanLike } from "../src/domain/focus.ts";
import { setTimeZone } from "../src/domain/time.ts";

const MIN = 60_000;

test("focus totals: work minus lost minutes, open segment counts to now", () => {
  const now = Date.parse("2026-12-04T10:00:00Z");
  const segs: SpanLike[] = [
    { kind: "work", startedAt: "2026-12-04T08:00:00Z", endedAt: "2026-12-04T08:50:00Z", roundId: 1 },
    { kind: "interruption", startedAt: "2026-12-04T08:50:00Z", endedAt: "2026-12-04T09:05:00Z", roundId: 1 },
    { kind: "break", startedAt: "2026-12-04T09:05:00Z", endedAt: "2026-12-04T09:15:00Z", roundId: 1 },
    { kind: "work", startedAt: "2026-12-04T09:40:00Z", endedAt: null, roundId: 2 },
  ];
  const t = totals(segs, 5, now);
  assert.equal(t.workMs, (50 + 20 - 5) * MIN);
  assert.equal(t.interruptionMs, 15 * MIN);
  assert.equal(t.breakMs, 10 * MIN);
  assert.equal(totals(segs, 500, now).workMs, 0);
  assert.equal(roundWorkMs(segs, 1, now), 50 * MIN);
  assert.equal(roundWorkMs(segs, 2, now), 20 * MIN);
});

test("focus block end: planned minutes minus closed work of the round", () => {
  assert.equal(blockEnd(45, 30 * MIN, "2026-12-04T10:00:00Z"), Date.parse("2026-12-04T10:15:00Z"));
  assert.equal(blockEnd(45, 60 * MIN, "2026-12-04T10:00:00Z"), Date.parse("2026-12-04T10:00:00Z"));
  assert.equal(minutesLost(61_000), 1);
  assert.equal(minutesLost(90_000), 2);
  assert.equal(minutesLost(0), 0);
});

test("focus split by day: a session over local midnight counts on both days", () => {
  setTimeZone("Europe/Istanbul");
  const now = Date.parse("2026-12-05T12:00:00Z");
  const segs: SpanLike[] = [
    { kind: "work", startedAt: "2026-12-04T20:00:00Z", endedAt: "2026-12-04T22:30:00Z" },
    { kind: "break", startedAt: "2026-12-04T22:30:00Z", endedAt: "2026-12-04T22:40:00Z" },
  ];
  const byDay = splitByDay(segs, now);
  assert.equal(byDay.get("2026-12-04")!.workMs, 60 * MIN);
  assert.equal(byDay.get("2026-12-05")!.workMs, 90 * MIN);
  assert.equal(byDay.get("2026-12-05")!.breakMs, 10 * MIN);
  const days = dayList(byDay, "2026-12-03", "2026-12-06");
  assert.deepEqual(
    days.map((d) => [d.date, d.workMs / MIN]),
    [
      ["2026-12-03", 0],
      ["2026-12-04", 60],
      ["2026-12-05", 90],
      ["2026-12-06", 0],
    ],
  );
});

import { createApp } from "../src/app.ts";
import { createSession, seedUsers } from "../src/auth/auth.ts";
import { loadConfig } from "../src/config.ts";
import { openDb } from "../src/db/db.ts";

function setup() {
  const cfg = loadConfig({ ALLOWED_EMAILS: "f@x.com:Alice,b@x.com:Bob", PUBLIC_URL: "https://agile.test" });
  const db = openDb(":memory:");
  seedUsers(db, cfg);
  const app = createApp(db, cfg);
  const alice = `la_session=${createSession(db, 1).id}`;
  const bob = `la_session=${createSession(db, 2).id}`;
  const call = async (method: string, path: string, body?: unknown, who = alice) => {
    const r = await app.request(path, {
      method,
      headers: { cookie: who, "content-type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    return { status: r.status, json: (await r.json()) as any };
  };
  return { db, call, bob };
}

function shiftSession(db: ReturnType<typeof openDb>, sessionId: number, minutes: number) {
  const ms = minutes * MIN;
  for (const r of db.prepare("SELECT id, started_at, ended_at FROM focus_segments WHERE session_id = ?").all(sessionId) as any[])
    db.prepare("UPDATE focus_segments SET started_at = ?, ended_at = ? WHERE id = ?").run(
      new Date(Date.parse(r.started_at) - ms).toISOString(),
      r.ended_at ? new Date(Date.parse(r.ended_at) - ms).toISOString() : null,
      r.id,
    );
  const s = db.prepare("SELECT started_at FROM focus_sessions WHERE id = ?").get(sessionId) as any;
  db.prepare("UPDATE focus_sessions SET started_at = ? WHERE id = ?").run(new Date(Date.parse(s.started_at) - ms).toISOString(), sessionId);
}

test("focus api: open session, task switch, interruption, mandatory review, results", async () => {
  const { call, bob } = setup();
  const t1 = (await call("POST", "/api/tasks", { title: "Ödev", assigneeIds: [1] })).json;
  const t2 = (await call("POST", "/api/tasks", { title: "Okuma", assigneeIds: [1] })).json;
  const start = await call("POST", "/api/focus/start", { mode: "open", taskIds: [t1.id, t2.id] });
  assert.equal(start.status, 201);
  assert.equal(start.json.phase, "work");
  assert.deepEqual(start.json.taskIds, [t1.id, t2.id]);
  assert.equal(start.json.segments[0].taskId, t1.id);
  assert.equal((await call("POST", "/api/focus/start", { mode: "open" })).status, 409);
  const boot = (await call("GET", "/api/bootstrap", undefined, bob)).json;
  assert.equal(boot.focus.length, 1);
  assert.equal(boot.focus[0].userId, 1);
  assert.equal(boot.focus[0].taskId, t1.id);

  const sw = await call("POST", "/api/focus/current/switch", { taskId: t2.id });
  assert.equal(sw.json.segments.length, 2);
  assert.equal(sw.json.segments[1].taskId, t2.id);
  assert.ok(sw.json.segments[0].endedAt);

  assert.equal((await call("POST", "/api/focus/current/interrupt", { reason: "nope" })).status, 400);
  const intr = await call("POST", "/api/focus/current/interrupt", { reason: "phone", note: "annem aradı" });
  assert.equal(intr.json.phase, "interrupted");
  assert.equal(intr.json.segments[2].kind, "interruption");
  assert.equal((await call("POST", "/api/focus/current/switch", { taskId: t1.id })).status, 409);
  const res = await call("POST", "/api/focus/current/resume", {});
  assert.equal(res.json.phase, "work");
  assert.equal(res.json.segments[3].taskId, t2.id);

  const stop = await call("POST", "/api/focus/current/stop");
  assert.equal(stop.json.phase, "review");
  assert.equal((await call("POST", "/api/focus/current/finish", { note: "" })).status, 400);
  const fin = await call("POST", "/api/focus/current/finish", {
    note: "iki konu bitti",
    results: [{ taskId: t2.id, outcome: "done" }],
  });
  assert.equal(fin.status, 200);
  assert.equal(fin.json.status, "finished");
  assert.equal(fin.json.phase, null);
  assert.deepEqual(fin.json.rounds[0].results, [{ taskId: t2.id, outcome: "done", note: null }]);
  assert.equal(fin.json.rounds[0].note, "iki konu bitti");
  assert.equal((await call("GET", "/api/focus/current")).json, null);
  assert.equal((await call("GET", "/api/bootstrap")).json.focus.length, 0);

  const range = (await call("GET", "/api/focus/range")).json;
  assert.equal(range.sessions.length, 1);
  assert.equal(range.days.length, 1);
  assert.equal((await call("DELETE", `/api/focus/sessions/${fin.json.id}`, undefined, bob)).status, 404);
  assert.equal((await call("GET", "/api/focus/range", undefined, bob)).json.sessions.length, 0);
});

test("focus api: timed block closes at its planned end, extend, overtime and lost minutes", async () => {
  const { db, call } = setup();
  const s = (await call("POST", "/api/focus/start", { mode: "timed", workMin: 30 })).json;
  assert.ok((await call("GET", "/api/bootstrap")).json.focus[0].blockEndsAt);
  shiftSession(db, s.id, 40);
  const cur = (await call("GET", "/api/focus/current")).json;
  assert.equal(cur.phase, "review");
  assert.equal(cur.workMs, 30 * MIN);

  const ext = (await call("POST", "/api/focus/current/extend", { minutes: 10 })).json;
  assert.equal(ext.phase, "work");
  assert.equal(ext.rounds[0].extraMin, 10);
  shiftSession(db, s.id, 15);
  assert.equal((await call("GET", "/api/focus/current")).json.phase, "review");

  const fin = (await call("POST", "/api/focus/current/finish", { note: "bitti", lostMin: 5, overtimeMin: 3 })).json;
  assert.equal(fin.workMs, (30 + 10 + 3 - 5) * MIN);
  assert.equal((await call("POST", "/api/focus/current/extend", { minutes: 5 })).status, 404);
  assert.equal((await call("POST", "/api/focus/start", { mode: "timed" })).status, 400);
});

test("focus api: resume can add the lost minutes to a timed block", async () => {
  const { db, call } = setup();
  const s = (await call("POST", "/api/focus/start", { mode: "timed", workMin: 25 })).json;
  await call("POST", "/api/focus/current/interrupt", { reason: "person" });
  const seg = db.prepare("SELECT id, started_at FROM focus_segments WHERE session_id = ? AND kind = 'interruption'").get(s.id) as any;
  db.prepare("UPDATE focus_segments SET started_at = ? WHERE id = ?").run(new Date(Date.parse(seg.started_at) - 12 * MIN).toISOString(), seg.id);
  const r = (await call("POST", "/api/focus/current/resume", { extend: true })).json;
  assert.equal(r.rounds[0].extraMin, 12);
  assert.ok(r.interruptionMs >= 12 * MIN);
});

test("focus api: cancel needs a reason; manual entries can be edited and deleted", async () => {
  const { call } = setup();
  await call("POST", "/api/focus/start", { mode: "open" });
  assert.equal((await call("POST", "/api/focus/current/cancel", { reason: "" })).status, 400);
  const cancelled = (await call("POST", "/api/focus/current/cancel", { reason: "misafir geldi" })).json;
  assert.equal(cancelled.status, "cancelled");
  assert.equal(cancelled.cancelReason, "misafir geldi");

  assert.equal((await call("POST", "/api/focus/sessions", { date: "2099-01-01", startTime: "10:00", endTime: "11:00" })).status, 400);
  const added = await call("POST", "/api/focus/sessions", { date: "2026-12-01", startTime: "23:30", endTime: "01:00", note: "gece" });
  assert.equal(added.status, 201);
  assert.equal(added.json.workMs, 90 * MIN);
  const range = (await call("GET", "/api/focus/range?from=2026-12-01&to=2026-12-02")).json;
  assert.deepEqual(
    range.days.map((d: any) => d.workMs / MIN),
    [30, 60],
  );
  const seg = added.json.segments[0];
  const edited = (await call("PATCH", `/api/focus/segments/${seg.id}`, { date: "2026-12-01", startTime: "20:00", endTime: "21:15" })).json;
  assert.equal(edited.workMs, 75 * MIN);
  assert.equal((await call("DELETE", `/api/focus/segments/${seg.id}`)).status, 409);
  const note = (await call("PATCH", `/api/focus/rounds/${added.json.rounds[0].id}`, { note: "düzeltildi" })).json;
  assert.equal(note.rounds[0].note, "düzeltildi");
  assert.equal((await call("DELETE", `/api/focus/sessions/${added.json.id}`)).status, 200);
});
