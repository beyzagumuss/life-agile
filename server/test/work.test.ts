import assert from "node:assert/strict";
import { test } from "node:test";
import { createApp } from "../src/app.ts";
import { createSession, seedUsers } from "../src/auth/auth.ts";
import { loadConfig } from "../src/config.ts";
import { openDb } from "../src/db/db.ts";
import { getTask } from "../src/db/repo.ts";
import { finishPlanning, startPlanning } from "../src/domain/sprint.ts";

function setup() {
  const cfg = loadConfig({ ALLOWED_EMAILS: "f@x.com:Alice,b@x.com:Bob", PUBLIC_URL: "https://agile.test" });
  const db = openDb(":memory:");
  seedUsers(db, cfg);
  const app = createApp(db, cfg);
  const cookie = `la_session=${createSession(db, 1).id}`;
  const call = async (method: string, path: string, body?: unknown) => {
    const res = await app.request(path, {
      method,
      headers: { cookie, "content-type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    return { status: res.status, data: await res.json() };
  };
  return { db, call };
}

test("work flag on tasks: default off, set, history", async () => {
  const { call } = setup();
  const plain = await call("POST", "/api/tasks", { title: "Market" });
  assert.equal(plain.data.isWork, false);
  const work = await call("POST", "/api/tasks", { title: "Rapor", isWork: true });
  assert.equal(work.data.isWork, true);
  const off = await call("PATCH", `/api/tasks/${work.data.id}`, { isWork: false });
  assert.equal(off.data.isWork, false);
  const history = await call("GET", `/api/tasks/${work.data.id}/history`);
  assert.ok(history.data.some((h: { field: string }) => h.field === "isWork"));
});

test("a work project makes its tasks work tasks", async () => {
  const { db, call } = setup();
  const project = await call("POST", "/api/epics", { title: "Müşteri X", isWork: true });
  assert.equal(project.data.isWork, true);
  const linked = await call("POST", "/api/tasks", { title: "API", epicId: project.data.id });
  assert.equal(linked.data.isWork, true);
  const kept = await call("POST", "/api/tasks", { title: "Not", epicId: project.data.id, isWork: false });
  assert.equal(kept.data.isWork, false);

  const goal = await call("POST", "/api/epics", { title: "Ev taşıma" });
  assert.equal(goal.data.isWork, false);
  const t = await call("POST", "/api/tasks", { title: "Kutu", epicId: goal.data.id });
  assert.equal(t.data.isWork, false);
  await call("PATCH", `/api/epics/${goal.data.id}`, { isWork: true });
  assert.equal(getTask(db, t.data.id)!.isWork, true);
});

test("work rule occurrences are work tasks", () => {
  const db = openDb(":memory:");
  db.exec("INSERT INTO users (email, name) VALUES ('f@x', 'Alice')");
  db.exec("INSERT INTO recurring_rules (title, freq, is_work) VALUES ('Standup', 'weekdays', 1)");
  db.exec("INSERT INTO recurring_rule_assignees (rule_id, user_id) VALUES (1, 1)");
  const s = startPlanning(db, "2026-11-15");
  finishPlanning(db);
  const rows = db.prepare("SELECT is_work FROM tasks WHERE sprint_id = ?").all(s.id) as { is_work: number }[];
  assert.equal(rows.length, 5);
  assert.ok(rows.every((r) => r.is_work === 1));
});

test("work feature is off by default and can be switched on", async () => {
  const { call } = setup();
  const boot = await call("GET", "/api/bootstrap");
  assert.equal(boot.data.uiFeatures.work, false);
  const res = await call("PUT", "/api/me/ui-prefs", { features: { work: true } });
  assert.equal(res.data.uiFeatures.work, true);
  assert.equal(res.data.uiFeatures.focus, true);
});
