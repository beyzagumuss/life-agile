import assert from "node:assert/strict";
import test from "node:test";
import { createApp } from "../src/app.ts";
import { createSession, seedUsers } from "../src/auth/auth.ts";
import { loadConfig } from "../src/config.ts";
import { openDb } from "../src/db/db.ts";

function setup(env: Record<string, string> = {}) {
  const db = openDb(":memory:");
  const cfg = loadConfig({
    DEV_LOGIN: "1",
    ALLOWED_EMAILS: "alice@test.local:Alice,bob@test.local:Bob",
    PREMIUM_EMAILS: "alice@test.local",
    ...env,
  });
  seedUsers(db, cfg);
  const app = createApp(db, cfg);
  const s1 = createSession(db, 1).id;
  const s2 = createSession(db, 2).id;
  const call = async (method: string, path: string, body?: unknown, session = s1, extraHeaders: Record<string, string> = {}) => {
    const res = await app.request(path, {
      method,
      headers: {
        cookie: `la_session=${session}`,
        ...(body !== undefined ? { "content-type": "application/json" } : {}),
        ...extraHeaders,
      },
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
    return { status: res.status, data: await res.json().catch(() => null) };
  };
  return { db, cfg, app, s1, s2, call };
}

test("per-user UI feature toggles and onboarding state", async () => {
  const { call } = setup();
  const boot1 = await call("GET", "/api/bootstrap");
  assert.equal(boot1.status, 200);
  assert.equal(boot1.data.uiFeatures.focus, true);
  assert.equal(boot1.data.onboarded, false);

  const upd = await call("PUT", "/api/me/ui-prefs", { features: { focus: false, ordinary: false }, onboarded: true });
  assert.equal(upd.status, 200);
  assert.equal(upd.data.uiFeatures.focus, false);
  assert.equal(upd.data.uiFeatures.ordinary, false);
  assert.equal(upd.data.uiFeatures.habits, true);
  assert.equal(upd.data.onboarded, true);

  const boot2 = await call("GET", "/api/bootstrap");
  assert.equal(boot2.data.uiFeatures.focus, false);
  assert.equal(boot2.data.onboarded, true);
});

test("premium AI whitelist gates LLM category suggestions while vector/local suggestions stay free", async () => {
  const { call, s1, s2 } = setup({ GEMINI_API_KEY: "test-key" });
  const b1 = await call("GET", "/api/bootstrap", undefined, s1);
  const b2 = await call("GET", "/api/bootstrap", undefined, s2);
  assert.equal(b1.data.isPremium, true);
  assert.equal(b2.data.isPremium, false);
  assert.ok(b1.data.envAccess.premiumEmails.includes("alice@test.local"));
  assert.equal(b2.data.envAccess, undefined);

  // Non-premium user gets 403 on LLM category suggestions.
  const denied = await call("POST", "/api/categories/suggest", {}, s2);
  assert.equal(denied.status, 403);
});

test("multi-tenant groups: private auto-create, max 1 shared group, invite + type-level sync join, 403 cross-tenant, leave", async () => {
  const { call, s1, s2 } = setup();

  // Both users auto-get their Kişisel private workspace.
  const g1 = await call("GET", "/api/groups", undefined, s1);
  assert.equal(g1.data.groups.length, 1);
  assert.equal(g1.data.groups[0].kind, "private");
  const alicePrivateId = g1.data.groups[0].id;

  // Bob cannot access Alice's private group via X-Group-Id header.
  const forbidden = await call("GET", "/api/bootstrap", undefined, s2, { "x-group-id": String(alicePrivateId) });
  assert.equal(forbidden.status, 403);

  // Alice creates a shared group; creating a second shared group is rejected (409).
  const created = await call("POST", "/api/groups", { name: "Bizim Ev" }, s1);
  assert.equal(created.status, 201);
  const sharedId = created.data.group.id;
  const second = await call("POST", "/api/groups", { name: "İkinci Grup" }, s1);
  assert.equal(second.status, 409);

  // Alice generates a group invite; Bob previews and joins with selective sync flags.
  const inv = await call("POST", `/api/groups/${sharedId}/invites`, {}, s1);
  assert.equal(inv.status, 201);
  const preview = await call("GET", `/api/groups/invite/${inv.data.token}`, undefined, s2);
  assert.equal(preview.status, 200);
  assert.equal(preview.data.groupName, "Bizim Ev");

  const joined = await call(
    "POST",
    "/api/groups/join",
    { token: inv.data.token, sync: { tasks: false, habits: true, recurring: false, ordinary: false, birthdays: true } },
    s2,
  );
  assert.equal(joined.status, 201);
  assert.deepEqual(joined.data.group.sync, { tasks: false, habits: true, recurring: false, ordinary: false, birthdays: true });

  // Bob updates sync flags later.
  const synced = await call("PATCH", `/api/groups/${sharedId}/sync`, { sync: { tasks: true } }, s2);
  assert.equal(synced.status, 200);
  assert.equal(synced.data.group.sync.tasks, true);

  // Bob cannot leave his private group, but can leave the shared group.
  const bobGroups = await call("GET", "/api/groups", undefined, s2);
  const bobPriv = bobGroups.data.groups.find((g: any) => g.kind === "private").id;
  assert.equal((await call("DELETE", `/api/groups/${bobPriv}/leave`, undefined, s2)).status, 400);
  const left = await call("DELETE", `/api/groups/${sharedId}/leave`, undefined, s2);
  assert.equal(left.status, 200);
  assert.equal(left.data.activeGroupId, bobPriv);
});

test("global master templates: Turkish-folded search and custom habit auto-registration", async () => {
  const { call, s1, s2 } = setup();
  const seeded = await call("GET", "/api/masters?kind=habit_good&q=yuruyus", undefined, s1);
  assert.equal(seeded.status, 200);
  assert.equal(seeded.data[0].name, "Yürüyüş");

  // Alice creates a custom habit; Bob sees it suggested in /api/masters.
  const h = await call("POST", "/api/habits", { name: "Çizim yapma", kind: "good" }, s1);
  assert.equal(h.status, 201);
  const found = await call("GET", "/api/masters?kind=habit_good&q=cizim", undefined, s2);
  assert.equal(found.status, 200);
  assert.equal(found.data[0].name, "Çizim yapma");
});

test("group data isolation across bootstrap, calendar items, and metrics", async () => {
  const { call, s1, s2 } = setup();
  const g0 = await call("GET", "/api/groups", undefined, s1);
  const privId = g0.data.groups[0].id;
  const created = await call("POST", "/api/groups", { name: "Ortak" }, s1);
  const sharedId = created.data.group.id;
  const inv = await call("POST", `/api/groups/${sharedId}/invites`, {}, s1);
  await call("POST", "/api/groups/join", { token: inv.data.token }, s2);

  // Create a task for Alice and a task ONLY for Bob inside the shared group, plus an event for Alice.
  const tAlice = await call(
    "POST",
    "/api/tasks",
    { title: "Ortak görev (Alice)", date: "2026-05-04", startTime: "10:00", endTime: "11:00", assigneeIds: [1] },
    s1,
    { "x-group-id": String(sharedId) },
  );
  assert.equal(tAlice.status, 201);
  const tBob = await call(
    "POST",
    "/api/tasks",
    { title: "Ortak görev (Bob)", date: "2026-05-04", startTime: "12:00", endTime: "13:00", assigneeIds: [2] },
    s2,
    { "x-group-id": String(sharedId) },
  );
  assert.equal(tBob.status, 201);
  const ev = await call(
    "POST",
    "/api/calendar-events",
    { title: "Ortak etkinlik", date: "2026-05-04", startTime: "14:00", endTime: "15:00", attendeeIds: [1] },
    s1,
    { "x-group-id": String(sharedId) },
  );
  assert.equal(ev.status, 201);
  const sp = await call("POST", "/api/planning/start", {}, s1, { "x-group-id": String(sharedId) });
  assert.equal(sp.status, 200);
  await call("POST", "/api/planning/finish", {}, s1, { "x-group-id": String(sharedId) });

  // Shared group sees both tasks, the event, and active sprint.
  const sharedBoot = await call("GET", "/api/bootstrap", undefined, s1, { "x-group-id": String(sharedId) });
  assert.ok(sharedBoot.data.tasks.some((x: any) => x.title === "Ortak görev (Alice)"));
  assert.ok(sharedBoot.data.tasks.some((x: any) => x.title === "Ortak görev (Bob)"));
  assert.ok(sharedBoot.data.activeSprint !== null);
  const sharedItems = await call("GET", "/api/items?from=2026-05-01&to=2026-05-10", undefined, s1, { "x-group-id": String(sharedId) });
  assert.equal(sharedItems.data.length, 3);
  const sharedMetrics = await call("GET", "/api/metrics", undefined, s1, { "x-group-id": String(sharedId) });
  assert.equal(sharedMetrics.data.sprints.length, 1);

  // Alice's Kişisel workspace includes shared items assigned to Alice (tagged with sharedId)
  // and excludes items assigned only to Bob, while keeping private sprints/metrics separate.
  const privBoot = await call("GET", "/api/bootstrap", undefined, s1, { "x-group-id": String(privId) });
  assert.equal(privBoot.data.tasks.length, 1);
  assert.equal(privBoot.data.tasks[0].title, "Ortak görev (Alice)");
  assert.equal(privBoot.data.tasks[0].groupId, sharedId);
  assert.equal(privBoot.data.activeSprint, null);
  const privItems = await call("GET", "/api/items?from=2026-05-01&to=2026-05-10", undefined, s1, { "x-group-id": String(privId) });
  assert.equal(privItems.data.length, 2); // Alice's shared task part + Alice's shared event
  const privMetrics = await call("GET", "/api/metrics", undefined, s1, { "x-group-id": String(privId) });
  assert.equal(privMetrics.data.sprints.length, 0);
});

test("silent master linking prevents duplicate categories, habits, and presets", async () => {
  const { call, s1 } = setup();
  const c1 = await call("POST", "/api/categories", { name: "Finans", color: "#8b5cf6" }, s1);
  assert.equal(c1.status, 201);
  const c2 = await call("POST", "/api/categories", { name: "  finans  ", color: "#f59e0b" }, s1);
  assert.equal(c2.status, 201);
  const finansRows = c2.data.filter((c: any) => c.name.toLowerCase() === "finans");
  assert.equal(finansRows.length, 1);

  // PATCH /categories/:id stays scoped to active group (no cross-group leak).
  const patched = await call("PATCH", `/api/categories/${finansRows[0].id}`, { color: "#10b981" }, s1);
  assert.equal(patched.status, 200);
  assert.equal(patched.data.filter((c: any) => c.name.toLowerCase() === "finans").length, 1);

  // Duplicate habit names in the same group link to the same habit via master_id.
  const h1 = await call("POST", "/api/habits", { name: "Kitap okuma", kind: "good" }, s1);
  const h2 = await call("POST", "/api/habits", { name: "kitap okuma", kind: "good" }, s1);
  assert.equal(h1.data.id, h2.data.id);

  // Duplicate ordinary presets link to the same preset via master_id.
  const p1 = await call("POST", "/api/ordinary-presets", { name: "Kahve molası" }, s1);
  const p2 = await call("POST", "/api/ordinary-presets", { name: "kahve molasi" }, s1);
  assert.equal(p1.data.id, p2.data.id);
});

test("personal workspace can be deleted when a shared group exists, and reopened or auto-restored on leave", async () => {
  const { call, s1 } = setup();
  // Cannot delete personal workspace when user has no shared group.
  const fail = await call("DELETE", "/api/groups/private", undefined, s1);
  assert.equal(fail.status, 400);

  // Create a shared group, then delete the personal workspace.
  const created = await call("POST", "/api/groups", { name: "Ortak" }, s1);
  assert.equal(created.status, 201);
  const sharedId = created.data.group.id;

  const del = await call("DELETE", "/api/groups/private", undefined, s1);
  assert.equal(del.status, 200);
  assert.equal(del.data.activeGroupId, sharedId);
  assert.equal(del.data.groups.length, 1);
  assert.equal(del.data.groups[0].kind, "shared");

  // Reopen personal workspace manually.
  const reopened = await call("POST", "/api/groups/private", undefined, s1);
  assert.equal(reopened.status, 201);
  assert.equal(reopened.data.groups.length, 2);

  // Delete again and leave shared group -> personal workspace is auto-restored.
  await call("DELETE", "/api/groups/private", undefined, s1);
  const left = await call("DELETE", `/api/groups/${sharedId}/leave`, undefined, s1);
  assert.equal(left.status, 200);
  assert.equal(left.data.groups.length, 1);
  assert.equal(left.data.groups[0].kind, "private");
});
