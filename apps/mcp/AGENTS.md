# MCP - AGENTS.md

> Full reference: [docs/mcp/](../../docs/mcp/README.md)

Standalone MCP server for Kreditožrouti.

## Directory Structure

```
apps/mcp/src/
├── index.ts / listen.ts / server.ts / app.ts   # server.ts also holds the server instructions; app.ts is createApp(catalogue)
├── tools.ts        # ToolError, toMcpJson, strict schemas, registerTool/registerResource/registerPrompt helpers
├── Catalogue/      # Catalogue - the only way tools read data; DatabaseCatalogue over core services
├── Courses/        # CourseSearch (parse, match, rank), CourseRefs (codes and ids), Combining (pairs, whole set)
├── Answers/        # Semester, Meetings, Conditions, CourseAnswer - records turned into what an assistant reads
├── Tools/          # CourseTools, TimetableTools, OptimizerTools, StudyPlanTools, params.ts (HH:MM)
├── Resources/      # FacultyResources, StudyPlanResources, CourseResources
├── Prompts/        # BuildSchedulePrompt, ExplorePlanPrompt
├── OAuth/          # signed client ids and tokens, codes, redirect allowlist, error page
├── Limits/         # RateLimit, limitRequests (per sign-in and per address)
├── Config/         # Config.ts - env vars (MYSQL_URI, MCP_PORT, NODE_ENV, LOG_LEVEL, MCP_BASE_URL, MCP_JWT_SECRET, MCP_ALLOWED_REDIRECT_HOSTS, MCP_TRUSTED_PROXY_HOPS)
├── Logger/ Database/
└── Tests/          # Vitest through a real MCP client; support/MemoryCatalogue replaces the database
```

## Path Aliases

| Alias    | Resolves to |
| -------- | ----------- |
| `@mcp/*` | `./src/*`   |

## Critical Invariants

Details: [MCP docs](../../docs/mcp/README.md).

- **No personal data**: never put a field with a lecturer, guarantor or other person in tool or resource payloads (the free texts of InSIS go out as they are); build answers field by field in `Answers/`; `toMcpJson()` strips `lecturer` at the edge as a second check. No Studolog ratings either.
- **Shared imports**: use `@kreditozrouti/core` and `@kreditozrouti/types`, never `@api/*`, `@scraper/*`, or `web/`.
- **Stateless HA**: `createServer()` runs fresh per HTTP request; `sessionIdGenerator: undefined`.
- **Dual transport**: `--stdio` -> StdioServerTransport (no OAuth); else Streamable HTTP on `POST /mcp` behind OAuth 2.1.
- **Answers**: always name the semester; put what was left out into `notes`; say `capacity_total`, never free seats; times `HH:MM`, dates ISO. An assistant takes a missing remark for "everything is fine".
- **Inputs**: schemas are strict at every level (`strict()`); refuse what cannot be honoured, with a `ToolError` that says what to do. Other errors are logged and answered in general words.
- **Conflicts** come only from core (`classOptions`, `unitsConflict`, `solveWithDeadline`), never from times compared here.
- **Limits** run in `Limits/limitRequests.ts` before dispatch, count the sign-in and the address (IPv6 by network), and must keep covering every message of a JSON-RPC batch. A tool that solves or compares timetables sets `runsSolver: true`, which puts it under the strict limit and into `Limits/SolverQueue.ts`: searches take turns, with a time budget per address.
- **stdout** belongs to the protocol in `--stdio` mode; log only through `logger`, which keeps the words of a query out.
- **Primitives**: use `server.registerTool/registerResource/registerPrompt`, never the deprecated `server.tool/resource/prompt`.
- **OAuth**: client ids and tokens are signed, not stored, each with a key of its own purpose; keep the store of codes bounded and the endpoints rate-limited; set `MCP_JWT_SECRET` in production; `MCP_BASE_URL` must equal the public URL.
- **redirect_uri**: only `OAuth/RedirectUri.ts` decides, at both `/register` and `/authorize`; never widen it to arbitrary hosts.
- **`GET /mcp/health`** must stay unauthenticated: the blackbox probe reaches this service only under `/mcp`.

## MCP Primitives

### Tools (model-controlled)

`vse_search_courses`, `vse_get_course`, `vse_check_timetable_conflicts`, `vse_optimize_timetable`, `vse_list_study_plans`, `vse_get_study_plan`

### Resources (application-controlled)

`vse://faculties`, `vse://study-plans`, `vse://study-plans/{faculty_id}`, `vse://course/{id}`

### Prompts (user-controlled)

`build_schedule` (args: semester?, faculty_id?), `explore_plan` (args: faculty_id)
