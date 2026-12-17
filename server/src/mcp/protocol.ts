// Stateless Streamable HTTP MCP endpoint (JSON-RPC 2.0, spec 2025-03-26). See openwiki/mcp.md.
import { Hono } from "hono";
import type { User } from "../../../shared/types.ts";
import type { AppEnv } from "../auth/auth.ts";
import { requireMcpToken } from "../auth/mcpAuth.ts";
import type { Config } from "../config.ts";
import type { DB } from "../db/db.ts";
import { MCP_TOOLS, TOOL_BY_NAME, ToolError, type InternalCall } from "./tools.ts";

const PROTOCOL_VERSION = "2025-03-26";
const SERVER_INFO = { name: "life-agile", version: "1.0.0" };

interface JsonRpcReq {
  jsonrpc?: unknown;
  id?: string | number | null;
  method?: unknown;
  params?: unknown;
}

interface JsonRpcRes {
  jsonrpc: "2.0";
  id: string | number | null;
  result?: unknown;
  error?: { code: number; message: string };
}

function rpcOk(id: string | number | null, result: unknown): JsonRpcRes {
  return { jsonrpc: "2.0", id, result };
}

function rpcErr(id: string | number | null, code: number, message: string): JsonRpcRes {
  return { jsonrpc: "2.0", id, error: { code, message } };
}

async function handleRpc(
  msg: JsonRpcReq,
  user: User,
  call: InternalCall,
): Promise<JsonRpcRes | null> {
  if (!msg || typeof msg !== "object" || msg.jsonrpc !== "2.0" || typeof msg.method !== "string") {
    return rpcErr(null, -32600, "Invalid Request");
  }
  const hasId = "id" in msg && msg.id !== undefined;
  const id = hasId ? (msg.id as string | number | null) : null;

  // Notifications have no id and receive no JSON-RPC response body.
  if (!hasId) return null;

  switch (msg.method) {
    case "initialize":
      return rpcOk(id, {
        protocolVersion: PROTOCOL_VERSION,
        capabilities: { tools: {} },
        serverInfo: SERVER_INFO,
      });

    case "ping":
      return rpcOk(id, {});

    case "tools/list":
      return rpcOk(id, {
        tools: MCP_TOOLS.map(({ name, description, inputSchema }) => ({ name, description, inputSchema })),
      });

    case "tools/call": {
      const p = msg.params && typeof msg.params === "object" ? (msg.params as Record<string, unknown>) : {};
      const name = typeof p.name === "string" ? p.name : "";
      const args = p.arguments && typeof p.arguments === "object" ? (p.arguments as Record<string, unknown>) : {};
      const tool = TOOL_BY_NAME.get(name);
      if (!tool) {
        return rpcOk(id, {
          content: [{ type: "text", text: `Unknown tool: ${name}` }],
          isError: true,
        });
      }
      try {
        const result = await tool.run(args, { user, call });
        return rpcOk(id, {
          content: [{ type: "text", text: JSON.stringify(result, null, 2) }],
          isError: false,
        });
      } catch (err) {
        const message = err instanceof ToolError ? err.message : err instanceof Error ? err.message : "Tool execution failed";
        return rpcOk(id, {
          content: [{ type: "text", text: message }],
          isError: true,
        });
      }
    }

    default:
      return rpcErr(id, -32601, `Method not found: ${msg.method}`);
  }
}

export function mcpRoutes(db: DB, cfg: Config, makeCall: (user: User) => InternalCall): Hono<AppEnv> {
  const app = new Hono<AppEnv>();

  app.use("*", async (c, next) => {
    c.header("Access-Control-Allow-Origin", "*");
    c.header("Access-Control-Allow-Methods", "POST, GET, DELETE, OPTIONS");
    c.header("Access-Control-Allow-Headers", "Authorization, Content-Type, MCP-Protocol-Version, Mcp-Session-Id");
    c.header("Access-Control-Expose-Headers", "WWW-Authenticate");
    if (c.req.method === "OPTIONS") return c.body(null, 204);
    await next();
  });

  app.use("*", requireMcpToken(db, cfg));

  app.post("/", async (c) => {
    let payload: unknown;
    try {
      payload = await c.req.json();
    } catch {
      return c.json(rpcErr(null, -32700, "Parse error"), 400);
    }
    const user = c.get("user");
    const call = makeCall(user);

    if (Array.isArray(payload)) {
      if (payload.length === 0) return c.json(rpcErr(null, -32600, "Invalid Request"), 400);
      const responses = (await Promise.all(payload.map((m) => handleRpc(m as JsonRpcReq, user, call)))).filter(
        (r): r is JsonRpcRes => r !== null,
      );
      if (responses.length === 0) return c.body(null, 202);
      return c.json(responses);
    }

    const res = await handleRpc(payload as JsonRpcReq, user, call);
    if (!res) return c.body(null, 202);
    return c.json(res);
  });

  app.get("/", (c) => c.json({ error: "Method Not Allowed" }, 405, { Allow: "POST, DELETE" }));
  app.delete("/", (c) => c.body(null, 204));

  return app;
}
