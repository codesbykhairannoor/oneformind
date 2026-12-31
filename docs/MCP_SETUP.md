# Tranvas MCP Server Integration Guide

Tranvas exposes a built-in **MCP (Model Context Protocol)** server over **Streamable HTTP** (`2025-03-26` and `2024-11-05` compatible) at:

```text
https://tranvas.com/api/mcp
```

It connects AI agents (Claude Desktop, Cursor, VS Code, or custom agents) to all **8 Tranvas Life OS modules**:
**Planner**, **Habits**, **Finance**, **Journal**, **Goals**, **Jobs**, **Study**, and **Calendar**, plus cross-module `get_workspace_overview` and entity `relations`.

---

## 1. Database Migration (Supabase / Postgres)

Run [scripts/mcp-migration.sql](../scripts/mcp-migration.sql) in the Supabase SQL Editor.

*(The Go backend also calls `shareddb.EnsureMCPTables(db)` idempotently on startup/first use, and the SQL migration additionally sets explicit Supabase RLS deny-by-default policies on `user_api_tokens` and `mcp_audit_logs`.)*

---

## 2. Generate Your Personal Access Token

1. Log in to Tranvas.
2. Open **Settings → AI Agent / MCP** (`/settings?tab=mcp` or `/id/settings?tab=mcp`).
3. Create a token with a name (e.g. `Claude Desktop`), scope (`read` or `read,write`), and optional expiration.
4. Copy the generated `trv_live_...` token immediately — only its SHA-256 hash is stored in Postgres.

> **Security guardrails:**
> - API tokens (`trv_live_...`) can **never** list, create, or revoke other tokens (`403 Forbidden`).
> - API tokens can **never** access payment/checkout endpoints (`403 Forbidden`).
> - `read` tokens strictly block all non-GET mutations and hide write tools from `tools/list`.
> - Revoking a token immediately invalidates the Go server's in-memory token cache.
> - Every MCP token call is recorded in `mcp_audit_logs`.

---

## 3. Connect Your MCP Client

Add this snippet to your MCP client config (e.g. Claude Desktop, Cursor, or VS Code):

```json
{
  "mcpServers": {
    "tranvas": {
      "url": "https://tranvas.com/api/mcp",
      "headers": {
        "Authorization": "Bearer trv_live_YOUR_TOKEN_HERE"
      }
    }
  }
}
```

### Quick Smoke Test via cURL

```bash
# Server metadata
curl "https://tranvas.com/api/mcp"

# List available tools
curl -X POST "https://tranvas.com/api/mcp" \
  -H "Content-Type: application/json" \
  -H "Authorization: Bearer trv_live_YOUR_TOKEN_HERE" \
  -d '{"jsonrpc":"2.0","id":1,"method":"tools/list"}'

# Get full 8-tab overview for today
curl -X POST "https://tranvas.com/api/mcp" \
  -H "Content-Type: application/json" \
  -H "Authorization: Bearer trv_live_YOUR_TOKEN_HERE" \
  -d '{"jsonrpc":"2.0","id":2,"method":"tools/call","params":{"name":"get_workspace_overview","arguments":{}}}'
```

---

## 4. Available Capabilities

- **Cross-Module:** `get_workspace_overview`, `get_user_profile`, `list_relations`, `create_relation`
- **Planner:** `list_planner_tasks`, `create_planner_task`, `update_planner_task`, `get_planner_daily`, `update_planner_daily`
- **Habits:** `list_habits`, `create_habit`, `update_habit`, `log_habit`
- **Finance:** `get_finance_summary`, `list_finance_transactions`, `create_finance_transaction`, `update_finance_transaction`, `list_finance_budgets`, `upsert_finance_budget`, `list_finance_savings`, `upsert_finance_saving`, `list_finance_assets`, `list_finance_categories`, `get_finance_yearly`
- **Journal:** `list_journals`, `create_journal`, `update_journal`
- **Goals:** `list_goals`, `create_goal`, `update_goal`, `add_goal_milestone`, `update_goal_milestone`
- **Jobs:** `list_jobs`, `create_job`, `update_job`
- **Study:** `list_study_courses`, `create_study_course`, `update_study_course`, `add_study_archive`
- **Calendar:** `get_calendar_month`, `create_calendar_event`, `update_calendar_event`
- **Resources:** `tranvas://overview/today`, `tranvas://planner/today`, `tranvas://habits/current`, `tranvas://finance/summary`, `tranvas://goals/active`, `tranvas://calendar/month`
- **Prompts:** `daily_briefing`, `weekly_review`, `finance_checkup`
