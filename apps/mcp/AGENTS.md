# MCP - AGENTS.md

> Full reference: [docs/mcp/](../../docs/mcp/README.md)

Standalone MCP server for Kreditožrouti.

## Directory Structure

```
apps/mcp/src/
├── index.ts / server.ts / app.ts
├── Config/         # Config.ts - env vars (MYSQL_URI, MCP_PORT, NODE_ENV, LOG_LEVEL, MCP_BASE_URL, MCP_JWT_SECRET, MCP_ALLOWED_REDIRECT_HOSTS)
├── Logger/         # logger.ts - pino instance
├── Database/       # client.ts (Kysely db singleton) - types come from @kreditozrouti/types
├── Tools/          # CourseTools, TimetableTools, OptimizerTools
│                   #   tools.ts - defineTool/registerTool, defineResource/registerResource,
│                   #              definePrompt/registerPrompt helpers
├── Resources/      # FacultyResources, StudyPlanResources, CourseResources
└── Prompts/        # BuildSchedulePrompt, ExplorePlanPrompt
```

## Path Aliases

| Alias    | Resolves to |
| -------- | ----------- |
| `@mcp/*` | `./src/*`   |

## Critical Invariants

Details: [MCP docs](../../docs/mcp/README.md).

- **No personal data**: never put lecturer, guarantor or other person names in tool or resource payloads; `toMcpJson()` in `tools.ts` strips `lecturer` at the edge.
- **Shared imports**: use `@kreditozrouti/core` and `@kreditozrouti/types`, never `@api/*`, `@scraper/*`, or `web/`.
- **Stateless HA**: `createServer()` runs fresh per HTTP request; `sessionIdGenerator: undefined`.
- **Dual transport**: `--stdio` -> StdioServerTransport (no OAuth); else Streamable HTTP on `POST /mcp` behind OAuth 2.1.
- **Times** are minutes from midnight (0-1439) in the DB; convert with `minutesToTime()` from `@kreditozrouti/core/domain`.
- **Optimizer rate limit** lives in `app.ts` before dispatch, not in tool handlers, and must keep covering JSON-RPC batches.
- **Primitives**: use `server.registerTool/registerResource/registerPrompt`, never the deprecated `server.tool/resource/prompt`.
- **OAuth**: keep the store bounded and its endpoints rate-limited; set `MCP_JWT_SECRET` in production; `MCP_BASE_URL` must equal the public URL.
- **redirect_uri**: only `OAuth/RedirectUri.ts` decides, at both `/register` and `/authorize`; never widen it to arbitrary hosts.
- **`GET /mcp/health`** must stay unauthenticated: the blackbox probe reaches this service only under `/mcp`.

## MCP Primitives

### Tools (model-controlled)

`vse_search_courses`, `vse_get_course`, `vse_check_timetable_conflicts`, `vse_optimize_timetable`

### Resources (application-controlled)

`vse://faculties`, `vse://study-plans`, `vse://study-plans/{faculty_id}`, `vse://course/{id}`

### Prompts (user-controlled)

`build_schedule` (args: semester, faculty_id?), `explore_plan` (args: faculty_id)
