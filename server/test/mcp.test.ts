import assert from "node:assert/strict";
import { test } from "node:test";
import { createApp } from "../src/app.ts";
import { createSession, seedUsers } from "../src/auth/auth.ts";
import { loadConfig } from "../src/config.ts";
import { openDb } from "../src/db/db.ts";
import { addClient } from "../src/realtime/hub.ts";

function setup() {
  const cfg = loadConfig({
    PUBLIC_URL: "https://agile.test",
    ALLOWED_EMAILS: "ada@test.local:Ada,ece@test.local:Ece",
    NODE_ENV: "production",
  });
  const db = openDb(":memory:");
  seedUsers(db, cfg);
  const app = createApp(db, cfg);
  const ada = db.prepare("SELECT id FROM users WHERE email = ?").get("ada@test.local") as { id: number };
  const ece = db.prepare("SELECT id FROM users WHERE email = ?").get("ece@test.local") as { id: number };
  const adaCookie = `la_session=${createSession(db, ada.id).id}`;
  const eceCookie = `la_session=${createSession(db, ece.id).id}`;

  const api = (method: string, path: string, data?: unknown, cookie = adaCookie) =>
    app.request(path, {
      method,
      headers: { cookie, "content-type": "application/json", origin: "https://agile.test" },
      body: data === undefined ? undefined : JSON.stringify(data),
    });

  const mcp = (body: unknown, token?: string) => {
    const headers: Record<string, string> = { "content-type": "application/json" };
    if (token) headers.authorization = `Bearer ${token}`;
    return app.request("/mcp", { method: "POST", headers, body: JSON.stringify(body) });
  };

  const callTool = async (token: string, name: string, args: Record<string, unknown> = {}) => {
    const res = await mcp({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name, arguments: args } }, token);
    assert.equal(res.status, 200);
    const json = (await res.json()) as { result: { content: { text: string }[]; isError: boolean } };
    return { isError: json.result.isError, text: json.result.content[0].text, data: json.result.isError ? null : JSON.parse(json.result.content[0].text) };
  };

  return { app, db, cfg, ada, ece, adaCookie, eceCookie, api, mcp, callTool };
}

test("token CRUD stores only hash and isolates users", async () => {
  const { db, api, eceCookie } = setup();
  const created = await api("POST", "/api/me/tokens", { name: "Claude Desktop" });
  assert.equal(created.status, 201);
  const body = (await created.json()) as { item: { id: number; name: string; prefix: string }; token: string; mcpUrl: string };
  assert.ok(body.token.startsWith("la_mcp_"));
  assert.equal(body.item.prefix, body.token.slice(0, 14));
  assert.equal(body.mcpUrl, "https://agile.test/mcp");

  // Plaintext token must never be stored in SQLite.
  const row = db.prepare("SELECT token_hash FROM api_tokens WHERE id = ?").get(body.item.id) as { token_hash: string };
  assert.notEqual(row.token_hash, body.token);
  assert.equal(row.token_hash.length, 64);

  const list = await (await api("GET", "/api/me/tokens")).json();
  assert.equal(list.length, 1);
  assert.equal(list[0].name, "Claude Desktop");

  // Partner cannot see or revoke Ada's token.
  const eceList = await (await api("GET", "/api/me/tokens", undefined, eceCookie)).json();
  assert.equal(eceList.length, 0);
  const badDel = await api("DELETE", `/api/me/tokens/${body.item.id}`, undefined, eceCookie);
  assert.equal(badDel.status, 404);

  const del = await api("DELETE", `/api/me/tokens/${body.item.id}`);
  assert.equal(del.status, 200);
  const after = await (await api("GET", "/api/me/tokens")).json();
  assert.equal(after.length, 0);
});

test("MCP auth rejects missing, invalid, and revoked tokens and stays isolated from /api", async () => {
  const { app, db, api, mcp } = setup();
  assert.equal((await mcp({ jsonrpc: "2.0", id: 1, method: "ping" })).status, 401);
  assert.equal((await mcp({ jsonrpc: "2.0", id: 1, method: "ping" }, "la_mcp_wrong")).status, 401);

  const { item, token } = (await (await api("POST", "/api/me/tokens", { name: "Cursor" })).json()) as {
    item: { id: number };
    token: string;
  };

  // Bearer token works on /mcp without Origin header.
  const ok = await mcp({ jsonrpc: "2.0", id: 1, method: "ping" }, token);
  assert.equal(ok.status, 200);
  const row = db.prepare("SELECT last_used_at FROM api_tokens WHERE id = ?").get(item.id) as { last_used_at: string | null };
  assert.ok(row.last_used_at);

  // Bearer token cannot access cookie-protected /api routes.
  const apiRes = await app.request("/api/me/tokens", { headers: { authorization: `Bearer ${token}` } });
  assert.equal(apiRes.status, 401);

  // Revoked token is rejected immediately.
  await api("DELETE", `/api/me/tokens/${item.id}`);
  assert.equal((await mcp({ jsonrpc: "2.0", id: 2, method: "ping" }, token)).status, 401);
});

test("MCP protocol handshake, tools/list safe mode, and error handling", async () => {
  const { app, api, mcp } = setup();
  const { token } = (await (await api("POST", "/api/me/tokens", { name: "Antigravity" })).json()) as { token: string };

  const init = await (await mcp({ jsonrpc: "2.0", id: 1, method: "initialize", params: {} }, token)).json();
  assert.equal(init.result.protocolVersion, "2025-03-26");
  assert.equal(init.result.serverInfo.name, "life-agile");

  const notif = await mcp({ jsonrpc: "2.0", method: "notifications/initialized" }, token);
  assert.equal(notif.status, 202);

  const list = await (await mcp({ jsonrpc: "2.0", id: 2, method: "tools/list" }, token)).json();
  const names = (list.result.tools as { name: string }[]).map((t) => t.name);
  assert.equal(names.length, 31);
  // Safe mode: no delete or sprint lifecycle transition tools.
  assert.ok(!names.some((n) => n.startsWith("delete_") || n.includes("finish_planning") || n.includes("start_planning")));

  const unknownMethod = await (await mcp({ jsonrpc: "2.0", id: 3, method: "foo/bar" }, token)).json();
  assert.equal(unknownMethod.error.code, -32601);

  const unknownTool = await (
    await mcp({ jsonrpc: "2.0", id: 4, method: "tools/call", params: { name: "does_not_exist", arguments: {} } }, token)
  ).json();
  assert.equal(unknownTool.result.isError, true);

  assert.equal((await app.request("/mcp", { method: "GET", headers: { authorization: `Bearer ${token}` } })).status, 405);
  assert.equal((await app.request("/mcp", { method: "DELETE", headers: { authorization: `Bearer ${token}` } })).status, 204);
});

test("MCP tools execute end-to-end across all 5 modules and broadcast SSE", async () => {
  const { db, ada, api, callTool } = setup();
  const { token } = (await (await api("POST", "/api/me/tokens", { name: "Test" })).json()) as { token: string };

  const events: string[] = [];
  const unsub = addClient({
    userId: ada.id,
    send: (_event, data) => {
      try {
        const parsed = JSON.parse(data) as { type?: string };
        if (parsed.type) events.push(parsed.type);
      } catch {}
    },
  });
  try {
    // Overview & categories
    const ov = await callTool(token, "get_overview");
    assert.equal(ov.isError, false);
    assert.equal(ov.data.me.email, "ada@test.local");

    const cat = await callTool(token, "create_category", { name: "Hobi", color: "#22c55e" });
    assert.equal(cat.isError, false);
    assert.ok(cat.data.some((c: { name: string }) => c.name === "Hobi"));

    // Epic + Task + Block + Checklist + Comment
    const epic = await callTool(token, "create_epic", { title: "Ev Yenileme" });
    assert.equal(epic.isError, false);
    const epicUpd = await callTool(token, "update_epic", { epicId: epic.data.id, description: "Mutfak ve salon" });
    assert.equal(epicUpd.isError, false);

    const task = await callTool(token, "create_task", {
      title: "Boyacı ara",
      epicId: epic.data.id,
      sp: 2,
      priority: 2,
    });
    assert.equal(task.isError, false);
    assert.deepEqual(task.data.assigneeIds, [ada.id]);
    assert.ok(events.includes("task.upsert"));

    const upd = await callTool(token, "update_task", { taskId: task.data.id, status: "in_progress" });
    assert.equal(upd.isError, false);
    assert.equal(upd.data.status, "in_progress");

    const blk = await callTool(token, "add_task_block", { taskId: task.data.id, date: "2026-12-18", startTime: "10:00", endTime: "11:00" });
    assert.equal(blk.isError, false);
    const blockId = blk.data.id;
    const blkDone = await callTool(token, "update_task_block", { blockId, status: "done" });
    assert.equal(blkDone.isError, false);

    const chk = await callTool(token, "add_checklist_item", { taskId: task.data.id, text: "Fiyat sor" });
    assert.equal(chk.isError, false);
    const chkDone = await callTool(token, "update_checklist_item", { itemId: chk.data.id, done: true });
    assert.equal(chkDone.isError, false);

    const cmt = await callTool(token, "add_task_comment", { taskId: task.data.id, body: "Arandı" });
    assert.equal(cmt.isError, false);

    const detail = await callTool(token, "get_task", { taskId: task.data.id, includeHistory: true });
    assert.equal(detail.isError, false);
    assert.equal(detail.data.checklist.length, 1);
    assert.equal(detail.data.comments.length, 1);
    assert.ok(detail.data.history.length > 0);

    // Calendar event + availability + get_today
    const ev = await callTool(token, "create_calendar_event", {
      title: "Dişçi",
      date: "2026-12-18",
      startTime: "14:00",
      endTime: "15:00",
      kind: "out",
    });
    assert.equal(ev.isError, false);
    const evId = ev.data[0].id;
    const evDone = await callTool(token, "update_calendar_event", { eventId: evId, status: "done" });
    assert.equal(evDone.isError, false);

    const av = await callTool(token, "set_availability", { date: "2026-12-18", kind: "half", note: "Öğleden sonra izin" });
    assert.equal(av.isError, false);

    const day = await callTool(token, "get_today", { date: "2026-12-18" });
    assert.equal(day.isError, false);
    assert.ok(day.data.items.length >= 2);
    assert.equal(day.data.availability.length, 1);

    // Habits
    const habitRes = await api("POST", "/api/habits", { name: "Su iç", kind: "good" });
    const habit = (await habitRes.json()) as { id: number };
    const log = await callTool(token, "log_habit", { habitId: habit.id, date: "2026-12-18", status: "done" });
    assert.equal(log.isError, false);
    const logUpd = await callTool(token, "update_habit_log", { logId: log.data.id, note: "2L" });
    assert.equal(logUpd.isError, false);
    const hStats = await callTool(token, "get_habit_stats");
    assert.equal(hStats.isError, false);

    // Recurring rule
    const rule = await callTool(token, "create_recurring_rule", { title: "Çiçek sula", freq: "weekly", weekdaysMask: 1 });
    assert.equal(rule.isError, false);
    const rules = await callTool(token, "list_recurring_rules");
    assert.equal(rules.isError, false);
    assert.equal(rules.data.length, 1);

    // Sprints & metrics
    const sprints = await callTool(token, "list_sprints");
    assert.equal(sprints.isError, false);
    const metrics = await callTool(token, "get_metrics");
    assert.equal(metrics.isError, false);

    // Activity feed recorded MCP writes
    const actCount = (db.prepare("SELECT count(*) AS n FROM activity").get() as { n: number }).n;
    assert.ok(actCount > 0);
  } finally {
    unsub();
  }
});
