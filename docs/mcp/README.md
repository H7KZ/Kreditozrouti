# MCP server

The standalone MCP server exposes VŠE course data through the [Model Context Protocol](https://modelcontextprotocol.io). It queries MySQL through `@kreditozrouti/core` services and `@kreditozrouti/types`; it does not call the API's HTTP routes.

## Connect

| Mode            | Start                                 | Endpoint                                 |
| --------------- | ------------------------------------- | ---------------------------------------- |
| Local stdio     | `node apps/mcp/dist/index.js --stdio` | Process stdin/stdout                     |
| Streamable HTTP | `node apps/mcp/dist/index.js`         | `POST /mcp` on `MCP_PORT` (default 3000) |

For stdio, configure an MCP client with the absolute path to `apps/mcp/dist/index.js`, argument `--stdio`, and `MYSQL_URI`. For HTTP, connect an OAuth-capable MCP client to `https://kreditozrouti.cz/mcp` or local `http://localhost:3000/mcp`.

HTTP mode requires a Bearer token from this server's OAuth flow. Discovery is at `/.well-known/oauth-authorization-server` and `/.well-known/oauth-protected-resource`; registration, authorization, and token endpoints are under `/mcp/oauth/`. Registration is automatic for allowed redirect URIs. HTTPS redirects must use a host in `MCP_ALLOWED_REDIRECT_HOSTS` (default `claude.ai,claude.com`, including subdomains); HTTP loopback callbacks are also allowed. The OAuth store is in memory with size and TTL bounds. Stdio mode does not use OAuth.

`GET /health` and `GET /mcp/health` are unauthenticated checks returning `{status, version, commit}`. The latter works through the production `/mcp` proxy route.

## Tools

| Name                            | Use                                                                                                                                                                                                                                                                                                            |
| ------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `vse_search_courses`            | Search by query (ranked full-text, or a course code), faculty, semester, and language; page with `limit` and `offset`. Uses the same search as the web app through `@kreditozrouti/core/course-search`, so `languages`, `level` and `mode_of_*` in results are normalised values (`czech`, `bachelor`, `exam`) |
| `vse_get_course`                | Get course detail by numeric ID                                                                                                                                                                                                                                                                                |
| `vse_check_timetable_conflicts` | Check 1-30 course IDs for overlaps                                                                                                                                                                                                                                                                             |
| `vse_optimize_timetable`        | Build ranked schedules or explore additions to a base selection                                                                                                                                                                                                                                                |

Optimizer `mode` is `build` or `explore`. It accepts up to 30 base courses; explore mode also takes `explore_course_ids` (up to 20). Optional constraints include required/excluded courses, credits, blackout windows, preferred days, and maximum consecutive minutes. HTTP optimizer calls, including JSON-RPC batches, are limited to 10 per minute. General MCP calls are limited to 100 per minute.

## Resources and prompts

| Resource                         | Data                  |
| -------------------------------- | --------------------- |
| `vse://faculties`                | Faculty IDs and names |
| `vse://study-plans`              | All study plans       |
| `vse://study-plans/{faculty_id}` | Plans for one faculty |
| `vse://course/{id}`              | Full course detail    |

`build_schedule` takes a required `semester` (ZS or LS) and optional `faculty_id`. `explore_plan` takes a required `faculty_id`. Source schemas are in `apps/mcp/src/Tools/`, `Resources/`, and `Prompts/`; `apps/mcp/src/server.ts` registers them.

## Time values

Course times and blackout windows use integer minutes from midnight: `08:00` is `480`. Get full course detail before checking slot conflicts.

## Configuration

| Variable                     | Purpose                                                        |
| ---------------------------- | -------------------------------------------------------------- |
| `MYSQL_URI`                  | Required MySQL connection                                      |
| `MCP_PORT`                   | HTTP port, default 3000                                        |
| `MCP_BASE_URL`               | Public URL for OAuth metadata, default `http://localhost:3000` |
| `MCP_JWT_SECRET`             | Required in production; local runs use an ephemeral value      |
| `MCP_ALLOWED_REDIRECT_HOSTS` | Comma-separated HTTPS redirect hosts                           |
| `NODE_ENV`, `LOG_LEVEL`      | Runtime mode and Pino log level                                |

HTTP mode creates a fresh MCP server per request with no session ID. `apps/mcp/src/Database/client.ts` owns its MySQL connection.

## Privacy

MCP output goes to third-party AI models, so it carries no lecturer, guarantor or other person names. `toMcpJson()` in `apps/mcp/src/tools.ts` strips `lecturer` from course units and optimizer results at the edge; the shared services still return it for the web app.

## Auth and routing

- `POST /mcp` requires an OAuth 2.1 bearer token. Approval is automatic (public data): no login screen, and dynamic client registration accepts any client. Tokens expire after 1 hour.
- The OAuth store is in memory but bounded (per-map cap, TTL, periodic sweep), and `register`, `authorize` and `token` are rate-limited, so a registration flood cannot grow the heap.
- `OAuth/RedirectUri.ts` allows a `redirect_uri` only for HTTPS hosts in `MCP_ALLOWED_REDIRECT_HOSTS` (default `claude.ai,claude.com`, subdomains included) and HTTP loopback callbacks (`localhost`, `127.0.0.1`, `[::1]`, any port) for installed clients. It is checked at `/register` and `/authorize`, so the flow cannot serve as an open redirect.
- `--stdio` mode never touches OAuth.
- The optimizer rate limit runs in `app.ts` before dispatch and also covers JSON-RPC batches: an array body is limited when any member calls `vse_optimize_timetable`.
- `/.well-known/oauth-*` is served by this process through a separate Traefik rule (`kreditozrouti-mcp-${PROJECT}-wellknown`). `GET /mcp/health` exists because Traefik routes only `PathPrefix(/mcp)` here, and the blackbox probe goes through Traefik.
