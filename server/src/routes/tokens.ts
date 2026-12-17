// Personal API token routes for MCP access. Cookie-authenticated only. See openwiki/mcp.md.
import { randomBytes } from "node:crypto";
import { Hono } from "hono";
import type { ApiToken } from "../../../shared/types.ts";
import type { AppEnv } from "../auth/auth.ts";
import { hashToken } from "../auth/password.ts";
import type { Config } from "../config.ts";
import type { DB } from "../db/db.ts";
import { nowIso } from "../db/db.ts";
import { body, HttpError, idParam, v } from "./common.ts";

export const MCP_TOKEN_PREFIX = "la_mcp_";

function mapToken(r: Record<string, any>): ApiToken {
  return {
    id: r.id,
    name: r.name,
    prefix: r.token_prefix,
    lastUsedAt: r.last_used_at,
    createdAt: r.created_at,
  };
}

/** Creates a new raw MCP token, its display prefix, and its SHA-256 hash. */
export function generateMcpToken(): { token: string; prefix: string; hash: string } {
  const token = `${MCP_TOKEN_PREFIX}${randomBytes(32).toString("base64url")}`;
  return { token, prefix: token.slice(0, 14), hash: hashToken(token) };
}

export function tokenRoutes(db: DB, cfg: Config): Hono<AppEnv> {
  const app = new Hono<AppEnv>();

  app.get("/me/tokens", (c) => {
    const rows = db
      .prepare("SELECT * FROM api_tokens WHERE user_id = ? AND revoked_at IS NULL ORDER BY id DESC")
      .all(c.get("user").id) as Record<string, any>[];
    return c.json(rows.map(mapToken));
  });

  app.post("/me/tokens", async (c) => {
    const b = await body(c);
    const name = v.str(b.name ?? "", "name", 60);
    if (!name) throw new HttpError(400, "Token adı gerekli.");
    const { token, prefix, hash } = generateMcpToken();
    const res = db
      .prepare("INSERT INTO api_tokens (user_id, name, token_hash, token_prefix) VALUES (?, ?, ?, ?)")
      .run(c.get("user").id, name, hash, prefix);
    const row = db.prepare("SELECT * FROM api_tokens WHERE id = ?").get(res.lastInsertRowid) as Record<string, any>;
    return c.json({ item: mapToken(row), token, mcpUrl: `${cfg.publicUrl}/mcp` }, 201);
  });

  app.delete("/me/tokens/:id", (c) => {
    const id = idParam(c);
    const res = db
      .prepare("UPDATE api_tokens SET revoked_at = ? WHERE id = ? AND user_id = ? AND revoked_at IS NULL")
      .run(nowIso(), id, c.get("user").id);
    if (res.changes === 0) throw new HttpError(404, "Token bulunamadı.");
    return c.json({ ok: true });
  });

  return app;
}
