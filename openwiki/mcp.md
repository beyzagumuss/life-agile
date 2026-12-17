# MCP Server

Life Agile exposes a Model Context Protocol (MCP) endpoint at `/mcp`. External AI clients (such as Claude Desktop, Cursor, and Antigravity) connect to this endpoint with a personal Bearer token.

## Transport

- Endpoint: `POST /mcp` (Streamable HTTP, stateless JSON-RPC 2.0, protocol version `2025-03-26`).
- `GET /mcp` returns `405 Method Not Allowed`.
- `DELETE /mcp` returns `204 No Content`.
- Supported JSON-RPC methods: `initialize`, `notifications/initialized`, `ping`, `tools/list`, `tools/call`.
- Implementation: `server/src/mcp/protocol.ts` and `server/src/mcp/tools.ts` (zero extra dependencies).

## Authentication

- Each user creates personal tokens in Settings (`/ayarlar` -> **MCP Erişimi**).
- Token management uses cookie-authenticated `/api/me/tokens` routes. An MCP token cannot create, list, or revoke tokens.
- A token has the prefix `la_mcp_` plus 32 random bytes (base64url). Only the SHA-256 hash is stored in `api_tokens`.
- Send the token in the `Authorization: Bearer <token>` header on `/mcp`.
- Valid requests update `api_tokens.last_used_at` (at most once per minute) and `users.last_seen_at`.
- MCP tokens only authenticate `/mcp`. They do not authenticate `/api/*` routes.

## Client configuration example

```json
{
  "mcpServers": {
    "life-agile": {
      "url": "https://<your-host>/mcp",
      "headers": {
        "Authorization": "Bearer la_mcp_..."
      }
    }
  }
}
```

## Safe mode and live sync

- Every MCP tool dispatches through the internal Hono domain router (`server/src/app.ts`).
- Mutations run the same validation, transactions, task history, activity log, partner push hooks, and SSE broadcasts as the web app. Open browser tabs update live.
- Safe mode excludes permanent deletes (`DELETE` routes) and sprint lifecycle transitions (`planning/start`, `planning/finish`, `planning/cancel`, `planning/schedule`). Task cancellation (`cancelled: true`) and item status marking (`planned`/`done`/`missed`) remain available.

## Tools (31)

| Group | Tools |
|---|---|
| Overview & Today | `get_overview`, `get_today` |
| Tasks & Backlog | `list_tasks`, `get_task`, `create_task`, `update_task`, `add_task_block`, `update_task_block`, `add_checklist_item`, `update_checklist_item`, `add_task_comment` |
| Calendar & Availability | `list_calendar_items`, `create_calendar_event`, `update_calendar_event`, `set_availability` |
| Habits | `list_habits`, `get_habit_stats`, `log_habit`, `update_habit_log` |
| Sprints, Epics & Metrics | `list_sprints`, `get_sprint_report`, `get_metrics`, `list_retro_items`, `add_retro_item`, `list_epics`, `create_epic`, `update_epic` |
| Recurring & Categories | `list_recurring_rules`, `create_recurring_rule`, `list_categories`, `create_category` |
