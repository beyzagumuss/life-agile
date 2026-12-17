// MCP OAuth 2.1 server: RFC 9728 / RFC 8414 discovery, RFC 7591 DCR, PKCE S256 authorize & token. See openwiki/mcp.md.
import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import type { Context } from "hono";
import { Hono } from "hono";
import { deleteCookie, getCookie, setCookie } from "hono/cookie";
import { SESSION_COOKIE, userFromSession } from "../auth/auth.ts";
import { publicOrigin } from "../auth/mcpAuth.ts";
import { hashToken } from "../auth/password.ts";
import type { Config } from "../config.ts";
import type { DB } from "../db/db.ts";
import { nowIso } from "../db/db.ts";
import { generateMcpToken } from "../routes/tokens.ts";

export const OAUTH_NEXT_COOKIE = "la_oauth_next";
const OAUTH_CSRF_COOKIE = "la_oauth_csrf";
const CODE_TTL_MS = 5 * 60_000;
const ACCESS_TOKEN_TTL_S = 365 * 86_400;

interface OAuthClientRow {
  client_id: string;
  client_secret_hash: string | null;
  client_name: string;
  redirect_uris: string;
}

interface OAuthCodeRow {
  code_hash: string;
  client_id: string;
  user_id: number;
  redirect_uri: string;
  code_challenge: string;
  code_challenge_method: string;
  scope: string;
  expires_at: string;
  used_at: string | null;
}

function escapeHtml(s: string): string {
  return s.replace(/[&<>"']/g, (ch) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[ch]!);
}

function validRedirectUri(raw: unknown): raw is string {
  if (typeof raw !== "string" || raw.length > 1000) return false;
  try {
    const u = new URL(raw);
    if (u.hash) return false;
    if (u.protocol === "https:") return true;
    if (u.protocol === "http:" && (u.hostname === "localhost" || u.hostname === "127.0.0.1")) return true;
    return false;
  } catch {
    return false;
  }
}

function parseRedirectUris(json: string): string[] {
  try {
    const parsed = JSON.parse(json);
    return Array.isArray(parsed) ? parsed.filter((x): x is string => typeof x === "string") : [];
  } catch {
    return [];
  }
}

function findClient(db: DB, clientId: string): OAuthClientRow | null {
  const row = db.prepare("SELECT * FROM oauth_clients WHERE client_id = ?").get(clientId) as OAuthClientRow | undefined;
  return row ?? null;
}

function pkceS256(verifier: string): string {
  return createHash("sha256").update(verifier).digest("base64url");
}

function safeEqual(a: string, b: string): boolean {
  const ba = Buffer.from(a);
  const bb = Buffer.from(b);
  return ba.length === bb.length && timingSafeEqual(ba, bb);
}

function setCors(c: Context): void {
  c.header("Access-Control-Allow-Origin", "*");
  c.header("Access-Control-Allow-Methods", "GET, POST, OPTIONS");
  c.header("Access-Control-Allow-Headers", "Authorization, Content-Type, MCP-Protocol-Version, Mcp-Session-Id");
}

function oauthError(c: Context, error: string, description: string, status: 400 | 401 = 400) {
  setCors(c);
  c.header("Cache-Control", "no-store");
  return c.json({ error, error_description: description }, status);
}

function renderConsentPage(opts: {
  clientName: string;
  userName: string;
  userEmail: string;
  csrf: string;
  params: Record<string, string>;
}): string {
  const hidden = Object.entries(opts.params)
    .map(([k, v]) => `<input type="hidden" name="${escapeHtml(k)}" value="${escapeHtml(v)}" />`)
    .join("\n");
  return `<!doctype html>
<html lang="tr">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>MCP Erişim İzni — Life Agile</title>
  <style>
    :root { color-scheme: light dark; }
    body { margin: 0; font-family: system-ui, -apple-system, sans-serif; display: grid; place-items: center; min-height: 100dvh; padding: 16px; background: #0b0f17; color: #e5e7eb; }
    @media (prefers-color-scheme: light) { body { background: #f8fafc; color: #0f172a; } .card { background: #ffffff; border-color: #e2e8f0; } .muted { color: #475569; } .btn-deny { background: #f1f5f9; color: #0f172a; } }
    .card { width: 100%; max-width: 420px; border: 1px solid #1f2937; border-radius: 12px; padding: 24px; background: #111827; box-shadow: 0 10px 30px rgba(0,0,0,.25); }
    h1 { margin: 0 0 8px; font-size: 18px; }
    p { margin: 0 0 14px; font-size: 14px; line-height: 1.5; }
    .muted { color: #9ca3af; font-size: 13px; }
    ul { margin: 0 0 18px; padding-left: 18px; font-size: 13px; line-height: 1.6; }
    .actions { display: flex; gap: 10px; justify-content: flex-end; }
    button { border: 0; border-radius: 8px; padding: 10px 16px; font-size: 14px; font-weight: 500; cursor: pointer; }
    .btn-allow { background: #2563eb; color: #fff; }
    .btn-deny { background: #1f2937; color: #e5e7eb; }
  </style>
</head>
<body>
  <div class="card">
    <h1>MCP Erişim İzni</h1>
    <p><strong>${escapeHtml(opts.clientName)}</strong>, Life Agile hesabına (<strong>${escapeHtml(opts.userName)}</strong> · ${escapeHtml(opts.userEmail)}) bağlanmak istiyor.</p>
    <p class="muted">İzin verilen işlemler (Güvenli Mod):</p>
    <ul>
      <li>Görev, backlog, takvim, alışkanlık, epik, sprint ve metrikleri okuma</li>
      <li>Görev, etkinlik, alışkanlık kaydı, epik, retro notu ve kural ekleme/güncelleme</li>
      <li>Kalıcı silme ve sprint kapatma/başlatma kapalıdır</li>
    </ul>
    <p class="muted">Bu bağlantıyı istediğin zaman Ayarlar → MCP Erişimi bölümünden iptal edebilirsin.</p>
    <form method="post" action="/oauth/authorize" class="actions">
      <input type="hidden" name="csrf" value="${escapeHtml(opts.csrf)}" />
      ${hidden}
      <button type="submit" name="decision" value="deny" class="btn-deny">Reddet</button>
      <button type="submit" name="decision" value="allow" class="btn-allow">İzin ver</button>
    </form>
  </div>
</body>
</html>`;
}

/** Public OAuth 2.1 discovery endpoints (/.well-known/*). */
export function oauthDiscoveryRoutes(cfg: Config): Hono {
  const app = new Hono();

  const protectedResource = (c: Context) => {
    setCors(c);
    const origin = publicOrigin(c, cfg);
    return c.json({
      resource: `${origin}/mcp`,
      authorization_servers: [origin],
      bearer_methods_supported: ["header"],
      scopes_supported: ["mcp"],
    });
  };

  const authServer = (c: Context) => {
    setCors(c);
    const origin = publicOrigin(c, cfg);
    return c.json({
      issuer: origin,
      authorization_endpoint: `${origin}/oauth/authorize`,
      token_endpoint: `${origin}/oauth/token`,
      registration_endpoint: `${origin}/oauth/register`,
      response_types_supported: ["code"],
      grant_types_supported: ["authorization_code"],
      token_endpoint_auth_methods_supported: ["none", "client_secret_post", "client_secret_basic"],
      code_challenge_methods_supported: ["S256"],
      scopes_supported: ["mcp"],
    });
  };

  app.options("*", (c) => {
    setCors(c);
    return c.body(null, 204);
  });
  app.get("/oauth-protected-resource", protectedResource);
  app.get("/oauth-protected-resource/mcp", protectedResource);
  app.get("/oauth-authorization-server", authServer);

  return app;
}

/** OAuth 2.1 endpoints mounted at /oauth. */
export function oauthRoutes(db: DB, cfg: Config): Hono {
  const app = new Hono();

  app.options("*", (c) => {
    setCors(c);
    return c.body(null, 204);
  });

  // RFC 7591 Dynamic Client Registration
  app.post("/register", async (c) => {
    setCors(c);
    let b: Record<string, unknown>;
    try {
      const parsed = await c.req.json();
      b = parsed && typeof parsed === "object" ? (parsed as Record<string, unknown>) : {};
    } catch {
      return oauthError(c, "invalid_client_metadata", "Invalid JSON body");
    }

    const rawUris = b.redirect_uris;
    if (!Array.isArray(rawUris) || rawUris.length === 0 || rawUris.length > 10 || !rawUris.every(validRedirectUri)) {
      return oauthError(c, "invalid_redirect_uri", "redirect_uris must contain valid https or localhost URLs");
    }

    const clientName =
      typeof b.client_name === "string" && b.client_name.trim() ? b.client_name.trim().slice(0, 60) : "MCP İstemcisi";
    const authMethod =
      b.token_endpoint_auth_method === "client_secret_post" || b.token_endpoint_auth_method === "client_secret_basic"
        ? b.token_endpoint_auth_method
        : "none";

    const clientId = `la_cli_${randomBytes(16).toString("base64url")}`;
    const clientSecret = authMethod === "none" ? null : `la_sec_${randomBytes(24).toString("base64url")}`;
    const secretHash = clientSecret ? hashToken(clientSecret) : null;

    db.prepare(
      "INSERT INTO oauth_clients (client_id, client_secret_hash, client_name, redirect_uris) VALUES (?, ?, ?, ?)",
    ).run(clientId, secretHash, clientName, JSON.stringify(rawUris));

    const res: Record<string, unknown> = {
      client_id: clientId,
      client_id_issued_at: Math.floor(Date.now() / 1000),
      client_name: clientName,
      redirect_uris: rawUris,
      grant_types: ["authorization_code"],
      response_types: ["code"],
      token_endpoint_auth_method: authMethod,
    };
    if (clientSecret) {
      res.client_secret = clientSecret;
      res.client_secret_expires_at = 0;
    }
    c.header("Cache-Control", "no-store");
    return c.json(res, 201);
  });

  // Authorization consent screen
  app.get("/authorize", (c) => {
    const responseType = c.req.query("response_type") ?? "";
    const clientId = c.req.query("client_id") ?? "";
    const redirectUri = c.req.query("redirect_uri") ?? "";
    const codeChallenge = c.req.query("code_challenge") ?? "";
    const codeChallengeMethod = c.req.query("code_challenge_method") ?? "";
    const state = c.req.query("state") ?? "";
    const scope = (c.req.query("scope") ?? "mcp").slice(0, 100);

    const client = findClient(db, clientId);
    if (!client) return c.text("Bilinmeyen OAuth istemcisi (client_id).", 400);
    const allowedUris = parseRedirectUris(client.redirect_uris);
    if (!allowedUris.includes(redirectUri)) return c.text("Geçersiz redirect_uri.", 400);

    const failRedirect = (err: string, desc: string) => {
      const u = new URL(redirectUri);
      u.searchParams.set("error", err);
      u.searchParams.set("error_description", desc);
      if (state) u.searchParams.set("state", state);
      return c.redirect(u.toString());
    };

    if (responseType !== "code") return failRedirect("unsupported_response_type", "Only response_type=code is supported");
    if (!codeChallenge || codeChallengeMethod !== "S256") {
      return failRedirect("invalid_request", "PKCE S256 code_challenge is required");
    }

    const user = userFromSession(db, getCookie(c, SESSION_COOKIE));
    if (!user) {
      const url = new URL(c.req.url);
      const nextPath = `${url.pathname}${url.search}`;
      setCookie(c, OAUTH_NEXT_COOKIE, nextPath, {
        httpOnly: true,
        secure: cfg.publicUrl.startsWith("https://"),
        sameSite: "Lax",
        path: "/",
        maxAge: 600,
      });
      return c.redirect(`/giris?next=${encodeURIComponent(nextPath)}`);
    }

    deleteCookie(c, OAUTH_NEXT_COOKIE, { path: "/" });
    const csrf = randomBytes(16).toString("base64url");
    setCookie(c, OAUTH_CSRF_COOKIE, csrf, {
      httpOnly: true,
      secure: cfg.publicUrl.startsWith("https://"),
      sameSite: "Lax",
      path: "/oauth/authorize",
      maxAge: 600,
    });

    c.header("Cache-Control", "no-store");
    return c.html(
      renderConsentPage({
        clientName: client.client_name,
        userName: user.name,
        userEmail: user.email,
        csrf,
        params: {
          client_id: clientId,
          redirect_uri: redirectUri,
          code_challenge: codeChallenge,
          code_challenge_method: codeChallengeMethod,
          state,
          scope,
        },
      }),
    );
  });

  // Authorization decision submit
  app.post("/authorize", async (c) => {
    const user = userFromSession(db, getCookie(c, SESSION_COOKIE));
    if (!user) return c.text("Oturum gerekli.", 401);

    const form = await c.req.parseBody();
    const str = (k: string) => (typeof form[k] === "string" ? (form[k] as string) : "");
    const csrfCookie = getCookie(c, OAUTH_CSRF_COOKIE);
    deleteCookie(c, OAUTH_CSRF_COOKIE, { path: "/oauth/authorize" });
    if (!csrfCookie || !safeEqual(csrfCookie, str("csrf"))) return c.text("Geçersiz CSRF belirteci.", 403);

    const clientId = str("client_id");
    const redirectUri = str("redirect_uri");
    const codeChallenge = str("code_challenge");
    const codeChallengeMethod = str("code_challenge_method");
    const state = str("state");
    const scope = (str("scope") || "mcp").slice(0, 100);
    const decision = str("decision");

    const client = findClient(db, clientId);
    if (!client || !parseRedirectUris(client.redirect_uris).includes(redirectUri)) {
      return c.text("Geçersiz istemci veya redirect_uri.", 400);
    }

    const target = new URL(redirectUri);
    if (decision !== "allow") {
      target.searchParams.set("error", "access_denied");
      if (state) target.searchParams.set("state", state);
      return c.redirect(target.toString());
    }

    if (!codeChallenge || codeChallengeMethod !== "S256") {
      target.searchParams.set("error", "invalid_request");
      if (state) target.searchParams.set("state", state);
      return c.redirect(target.toString());
    }

    const code = randomBytes(32).toString("base64url");
    const expiresAt = new Date(Date.now() + CODE_TTL_MS).toISOString();
    db.prepare("DELETE FROM oauth_codes WHERE expires_at < ?").run(nowIso());
    db.prepare(
      `INSERT INTO oauth_codes (code_hash, client_id, user_id, redirect_uri, code_challenge, code_challenge_method, scope, expires_at)
       VALUES (?, ?, ?, ?, ?, 'S256', ?, ?)`,
    ).run(hashToken(code), clientId, user.id, redirectUri, codeChallenge, scope, expiresAt);

    target.searchParams.set("code", code);
    if (state) target.searchParams.set("state", state);
    return c.redirect(target.toString());
  });

  // Token exchange (authorization_code + PKCE S256)
  app.post("/token", async (c) => {
    setCors(c);
    let params: Record<string, string> = {};
    const ct = c.req.header("content-type") ?? "";
    try {
      if (ct.includes("application/json")) {
        const j = (await c.req.json()) as Record<string, unknown>;
        for (const [k, v] of Object.entries(j ?? {})) if (typeof v === "string") params[k] = v;
      } else {
        const body = await c.req.parseBody();
        for (const [k, v] of Object.entries(body)) if (typeof v === "string") params[k] = v;
      }
    } catch {
      return oauthError(c, "invalid_request", "Malformed token request body");
    }

    // Extract client credentials from Basic header or request body.
    let clientId = params.client_id ?? "";
    let clientSecret = params.client_secret ?? "";
    const authHeader = c.req.header("authorization") ?? "";
    const basic = /^Basic\s+(\S+)$/i.exec(authHeader.trim());
    if (basic) {
      const decoded = Buffer.from(basic[1], "base64").toString("utf8");
      const sep = decoded.indexOf(":");
      if (sep > 0) {
        clientId = decodeURIComponent(decoded.slice(0, sep));
        clientSecret = decodeURIComponent(decoded.slice(sep + 1));
      }
    }

    if (params.grant_type !== "authorization_code") {
      return oauthError(c, "unsupported_grant_type", "Only authorization_code is supported");
    }
    const code = params.code ?? "";
    const redirectUri = params.redirect_uri ?? "";
    const codeVerifier = params.code_verifier ?? "";
    if (!code || !redirectUri || !codeVerifier || !clientId) {
      return oauthError(c, "invalid_request", "Missing code, redirect_uri, code_verifier, or client_id");
    }

    const client = findClient(db, clientId);
    if (!client) return oauthError(c, "invalid_client", "Unknown client_id", 401);
    if (client.client_secret_hash) {
      if (!clientSecret || !safeEqual(hashToken(clientSecret), client.client_secret_hash)) {
        return oauthError(c, "invalid_client", "Invalid client_secret", 401);
      }
    }

    const codeHash = hashToken(code);
    const row = db.prepare("SELECT * FROM oauth_codes WHERE code_hash = ?").get(codeHash) as OAuthCodeRow | undefined;
    if (!row || row.used_at || row.expires_at <= nowIso()) {
      return oauthError(c, "invalid_grant", "Authorization code is invalid or expired");
    }
    if (row.client_id !== clientId || row.redirect_uri !== redirectUri) {
      return oauthError(c, "invalid_grant", "Client or redirect_uri mismatch");
    }
    if (!safeEqual(pkceS256(codeVerifier), row.code_challenge)) {
      return oauthError(c, "invalid_grant", "PKCE verification failed");
    }

    // Consume authorization code atomically (single use).
    const consumed = db
      .prepare("UPDATE oauth_codes SET used_at = ? WHERE code_hash = ? AND used_at IS NULL")
      .run(nowIso(), codeHash);
    if (consumed.changes !== 1) return oauthError(c, "invalid_grant", "Authorization code already used");

    // Issue a real MCP token tracked in api_tokens so the user can see and revoke it in Settings.
    const { token, prefix, hash } = generateMcpToken();
    const tokenName = `${client.client_name} (OAuth)`.slice(0, 60);
    db.prepare("INSERT INTO api_tokens (user_id, name, token_hash, token_prefix) VALUES (?, ?, ?, ?)").run(
      row.user_id,
      tokenName,
      hash,
      prefix,
    );

    c.header("Cache-Control", "no-store");
    return c.json({
      access_token: token,
      token_type: "Bearer",
      expires_in: ACCESS_TOKEN_TTL_S,
      scope: row.scope,
    });
  });

  return app;
}
