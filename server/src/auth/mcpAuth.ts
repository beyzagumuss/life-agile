// Bearer token authentication for the MCP endpoint. See openwiki/mcp.md.
import type { Context, MiddlewareHandler } from "hono";
import type { User } from "../../../shared/types.ts";
import type { Config } from "../config.ts";
import type { AppEnv } from "./auth.ts";
import { hashToken } from "./password.ts";
import type { DB } from "../db/db.ts";
import { nowIso } from "../db/db.ts";
import { mapUser, touchSeen, USER_COLS } from "../db/repo.ts";

const lastUsedThrottle = new WeakMap<DB, Map<number, number>>();

function touchTokenUsed(db: DB, tokenId: number): void {
  let map = lastUsedThrottle.get(db);
  if (!map) {
    map = new Map();
    lastUsedThrottle.set(db, map);
  }
  const now = Date.now();
  if ((map.get(tokenId) ?? 0) > now - 60_000) return;
  map.set(tokenId, now);
  db.prepare("UPDATE api_tokens SET last_used_at = ? WHERE id = ?").run(nowIso(), tokenId);
}

/** Resolves a Bearer token to its active user, or returns null. */
export function userFromApiToken(db: DB, rawToken: string | undefined): User | null {
  if (!rawToken) return null;
  const row = db
    .prepare(
      `SELECT t.id AS token_id, ${USER_COLS}
       FROM api_tokens t JOIN users u ON u.id = t.user_id
       WHERE t.token_hash = ? AND t.revoked_at IS NULL`,
    )
    .get(hashToken(rawToken)) as (Record<string, any> & { token_id: number }) | undefined;
  if (!row) return null;
  touchTokenUsed(db, row.token_id);
  touchSeen(db, row.id);
  return mapUser(row);
}

/** Resolves the public origin for OAuth metadata and WWW-Authenticate headers. */
export function publicOrigin(c: Context, cfg: Config): string {
  if (!cfg.publicUrlDefault) return cfg.publicUrl.replace(/\/+$/, "");
  const proto = c.req.header("x-forwarded-proto")?.split(",")[0]?.trim();
  const host = c.req.header("x-forwarded-host")?.split(",")[0]?.trim() || c.req.header("host");
  if (proto && host) return `${proto}://${host}`;
  try {
    return new URL(c.req.url).origin;
  } catch {
    return cfg.publicUrl.replace(/\/+$/, "");
  }
}

/** Requires a valid Bearer API token for /mcp requests. */
export function requireMcpToken(db: DB, cfg: Config): MiddlewareHandler<AppEnv> {
  return async (c, next) => {
    const auth = c.req.header("authorization") ?? "";
    const match = /^Bearer\s+(\S+)$/i.exec(auth.trim());
    const user = userFromApiToken(db, match?.[1]);
    if (!user) {
      const origin = publicOrigin(c, cfg);
      c.header(
        "WWW-Authenticate",
        `Bearer realm="life-agile-mcp", resource_metadata="${origin}/.well-known/oauth-protected-resource"`,
      );
      return c.json({ jsonrpc: "2.0", id: null, error: { code: -32001, message: "Unauthorized" } }, 401);
    }
    c.set("user", user);
    c.set("clientId", null);
    await next();
  };
}
