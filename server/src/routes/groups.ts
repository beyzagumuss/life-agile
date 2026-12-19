// Multi-tenant group (workspace) routes: list, create shared (max 1), switch, invite, join with sync flags, leave.
import { Hono } from "hono";
import type { GroupSyncFlags } from "../../../shared/types.ts";
import type { AppEnv } from "../auth/auth.ts";
import type { Config } from "../config.ts";
import type { DB } from "../db/db.ts";
import {
  createGroupInvite,
  createPrivateGroup,
  createSharedGroup,
  deletePrivateGroup,
  isGroupMember,
  joinGroupByInvite,
  leaveSharedGroup,
  listUserGroups,
  previewGroupInvite,
  updateGroupSync,
} from "../domain/groups.ts";
import { body, HttpError, idParam, v } from "./common.ts";

function parseSync(raw: unknown): Partial<GroupSyncFlags> {
  if (!raw || typeof raw !== "object") return {};
  const b = raw as Record<string, unknown>;
  const out: Partial<GroupSyncFlags> = {};
  for (const k of ["tasks", "habits", "recurring", "ordinary", "birthdays"] as const) {
    if (k in b) out[k] = !!b[k];
  }
  return out;
}

export function groupRoutes(db: DB, cfg: Config): Hono<AppEnv> {
  const app = new Hono<AppEnv>();

  app.get("/groups", (c) => c.json({ activeGroupId: c.get("groupId"), groups: listUserGroups(db, c.get("user").id) }));

  app.post("/groups", async (c) => {
    const b = await body(c);
    const name = v.str(b.name, "name", 60);
    if (!name) throw new HttpError(400, "name required");
    try {
      const group = createSharedGroup(db, c.get("user").id, name, parseSync(b.sync));
      return c.json({ group, groups: listUserGroups(db, c.get("user").id) }, 201);
    } catch (e: any) {
      if (e?.message === "MAX_SHARED_GROUPS") throw new HttpError(409, "En fazla 1 ortak gruba katılabilirsin.");
      throw e;
    }
  });

  app.post("/groups/:id/switch", (c) => {
    const gid = idParam(c);
    const uid = c.get("user").id;
    if (!isGroupMember(db, gid, uid)) throw new HttpError(403, "forbidden group");
    db.prepare("UPDATE users SET active_group_id = ? WHERE id = ?").run(gid, uid);
    return c.json({ activeGroupId: gid, groups: listUserGroups(db, uid) });
  });

  app.post("/groups/:id/invites", (c) => {
    const gid = idParam(c);
    try {
      const { token, expiresAt } = createGroupInvite(db, gid, c.get("user").id);
      return c.json({ url: `${cfg.publicUrl}/katil?token=${token}`, token, expiresAt }, 201);
    } catch (e: any) {
      if (e?.message === "NOT_SHARED_GROUP") throw new HttpError(400, "Kişisel gruba davet oluşturulamaz.");
      if (e?.message === "FORBIDDEN") throw new HttpError(403, "forbidden group");
      throw e;
    }
  });

  app.get("/groups/invite/:token", (c) => {
    const info = previewGroupInvite(db, c.req.param("token"));
    if (!info) throw new HttpError(404, "Davet geçersiz ya da süresi dolmuş.");
    return c.json(info);
  });

  app.post("/groups/join", async (c) => {
    const b = await body(c);
    const token = v.str(b.token, "token", 120);
    if (!token) throw new HttpError(400, "token required");
    try {
      const group = joinGroupByInvite(db, c.get("user").id, token, parseSync(b.sync));
      return c.json({ group, groups: listUserGroups(db, c.get("user").id) }, 201);
    } catch (e: any) {
      if (e?.message === "INVALID_INVITE") throw new HttpError(404, "Davet geçersiz ya da süresi dolmuş.");
      if (e?.message === "MAX_SHARED_GROUPS") throw new HttpError(409, "En fazla 1 ortak gruba katılabilirsin.");
      throw e;
    }
  });

  app.patch("/groups/:id/sync", async (c) => {
    const gid = idParam(c);
    const b = await body(c);
    try {
      const group = updateGroupSync(db, gid, c.get("user").id, parseSync(b.sync ?? b));
      return c.json({ group, groups: listUserGroups(db, c.get("user").id) });
    } catch (e: any) {
      if (e?.message === "FORBIDDEN") throw new HttpError(403, "forbidden group");
      throw e;
    }
  });

  app.post("/groups/private", (c) => {
    const uid = c.get("user").id;
    const group = createPrivateGroup(db, uid);
    return c.json({ group, groups: listUserGroups(db, uid) }, 201);
  });

  app.delete("/groups/private", (c) => {
    const uid = c.get("user").id;
    try {
      const activeGroupId = deletePrivateGroup(db, uid);
      return c.json({ activeGroupId, groups: listUserGroups(db, uid) });
    } catch (e: any) {
      if (e?.message === "NEED_AT_LEAST_ONE_GROUP") throw new HttpError(400, "Başka bir grubun yokken Kişisel alan kapatılamaz.");
      throw e;
    }
  });

  app.delete("/groups/:id/leave", (c) => {
    const gid = idParam(c);
    const uid = c.get("user").id;
    try {
      const activeGroupId = leaveSharedGroup(db, gid, uid);
      return c.json({ activeGroupId, groups: listUserGroups(db, uid) });
    } catch (e: any) {
      if (e?.message === "CANNOT_LEAVE_PRIVATE") throw new HttpError(400, "Kişisel gruptan ayrılınamaz.");
      if (e?.message === "FORBIDDEN") throw new HttpError(403, "forbidden group");
      throw e;
    }
  });

  return app;
}
