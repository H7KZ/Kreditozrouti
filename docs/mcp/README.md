# MCP server

The standalone MCP server lets AI assistants search VŠE courses, check conflicts and build timetables through the [Model Context Protocol](https://modelcontextprotocol.io). It queries MySQL through `@kreditozrouti/core` services and `@kreditozrouti/types`; it does not call the API's HTTP routes.

The server is an interface like the website: an assistant reads the names, descriptions and answers below and then tells a student what to register. Students get the [guide page](../../apps/web/src/pages/docs/en/mcp.md) instead of this one.

## Connect

| Mode            | Start                                 | Endpoint                                 |
| --------------- | ------------------------------------- | ---------------------------------------- |
| Local stdio     | `node apps/mcp/dist/index.js --stdio` | Process stdin/stdout, logs on stderr     |
| Streamable HTTP | `node apps/mcp/dist/index.js`         | `POST /mcp` on `MCP_PORT` (default 3000) |

For stdio, configure an MCP client with the absolute path to `apps/mcp/dist/index.js`, argument `--stdio`, and `MYSQL_URI`. For HTTP, connect an OAuth-capable MCP client to `https://kreditozrouti.cz/mcp` or local `http://localhost:3000/mcp`.

`GET /mcp` in a browser redirects to the guide; any other method than `POST` gets 405. `GET /health` and `GET /mcp/health` are unauthenticated checks returning `{status, version, commit}`. The latter works through the production `/mcp` proxy route.

## Tools

| Name                            | Use                                                                                                                                                                                                 |
| ------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `vse_search_courses`            | Short records by words, course codes, faculty, language, level, completion, credits, day and time, study plan and category. Page with `limit` (up to 50) and `offset` (`next_offset` in the answer) |
| `vse_get_course`                | One course by code or id: classes, capacity, conditions, assessment, aims; contents and literature with `include_syllabus`                                                                          |
| `vse_check_timetable_conflicts` | Whether 1-30 courses can be taken together, per pair and all at once                                                                                                                                |
| `vse_optimize_timetable`        | Up to three ranked timetables of up to 30 courses (`build`), or which of up to 20 further courses fit next to them (`explore`)                                                                      |
| `vse_list_study_plans`          | Find the id of a study plan by code, Czech name, faculty and the year the student started. Many clients leave resources to the person, so an assistant could not find a plan without this tool      |
| `vse_get_study_plan`            | Courses of a plan by their role; university-wide sections are only counted unless `category` asks for them                                                                                          |

### Rules of the answers

- **One semester.** Without `semester` and `academic_year` a tool uses the semester students plan now (`getUpcomingPeriod()`). Every answer names its semester in words. Courses of two semesters are refused.
- **Codes or ids.** A course is named by its code (`4EK201`, spaces allowed) or by the id from an earlier answer. Ids change between semesters.
- **Nothing is ignored.** An unknown parameter, faculty, language, or a class in `locked_unit_ids` that cannot be kept is an error that lists what is valid.
- **Nothing is left out silently.** `notes` names courses that were not found, have no published times, or were hidden by a filter (faculty, day and time, level, credits, language, completion) because a field is missing in our data, each with their number. A course without times is never called free.
- **Search order.** Titles that begin with the words come first, then other titles, then the full-text relevance of the shared search.
- **Conflicts.** A class is taken with all its meetings and the rule is `unitsConflict` from core, as on the website: odd and even weeks and single dates count. Two courses conflict only when no choice of classes solves it (`can_be_combined: false`). Conditions of InSIS that forbid the pair come before the answer about times.
- **Optimizer.** Lower `score` is better and `score_reasons` says why it is not 0. When nothing fits, `answer` gives the reason and `if_one_is_left_out` what helps. `blackout_windows` need a `day`; without times they block the whole day.
- **Capacity** is `capacity_total`, the size of the group. Free seats are not in the data.
- **Age and source.** `data_from` or `data` is the day of the last read from InSIS, `insis_url` the stored InSIS address.
- **Times** are `HH:MM`, dates ISO, and every meeting has its weekday. Minutes from midnight stay inside the services.
- **Errors** say what to do next. Only a `ToolError` reaches the client; anything else is logged and answered with a general text.
- **Studolog ratings** are not in MCP: the partner terms do not cover passing them on.

## Resources and prompts

| Resource                         | Data                                            |
| -------------------------------- | ----------------------------------------------- |
| `vse://faculties`                | Faculty codes and names                         |
| `vse://study-plans`              | All study plans (over 100,000 characters)       |
| `vse://study-plans/{faculty_id}` | Plans of one faculty                            |
| `vse://course/{id}`              | The answer of `vse_get_course` for a code or id |

An unknown course or faculty is an MCP error. `build_schedule` takes an optional `semester` (ZS or LS) and `faculty_id`. `explore_plan` takes a required `faculty_id`.

## Code

`Tools/`, `Resources/` and `Prompts/` hold the schemas, `src/server.ts` registers them and writes the server instructions. `Courses/` finds, ranks and compares courses, `Answers/` turns records into what an assistant reads. Everything is read through the `Catalogue` interface, so the tests in `src/Tests/` ask the server through a real MCP client without a database: `pnpm --filter @kreditozrouti/mcp run test`.

## Configuration

| Variable                     | Purpose                                                                                                                                                      |
| ---------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `MYSQL_URI`                  | Required MySQL connection                                                                                                                                    |
| `MCP_PORT`                   | HTTP port, default 3000                                                                                                                                      |
| `MCP_BASE_URL`               | Public URL for OAuth metadata, default `http://localhost:3000`                                                                                               |
| `MCP_JWT_SECRET`             | Signs tokens and client ids. Required in production, at least 32 characters (a shorter one is a warning in the log); local runs use a value of their process |
| `MCP_ALLOWED_REDIRECT_HOSTS` | Comma-separated HTTPS redirect hosts                                                                                                                         |
| `MCP_TRUSTED_PROXY_HOPS`     | Our proxies in front of the server, 1 by default and 2 in production; limits count the visitor before them                                                   |
| `NODE_ENV`, `LOG_LEVEL`      | Runtime mode and Pino log level                                                                                                                              |

HTTP mode creates a fresh MCP server per request with no session ID. `apps/mcp/src/Database/client.ts` owns its MySQL connection; a read gets an error after about 4 seconds, as in the api ([limits](../api/DATABASE.md#connections)). When the port is taken, the process ends with an error.

## Privacy

MCP output goes to third-party AI models, so it has no field with a lecturer, guarantor or other person. Texts written in InSIS, the note of a class and the syllabus, go out as they are and can name somebody. The answers are built field by field without them, and `toMcpJson()` in `apps/mcp/src/tools.ts` drops `lecturer` at the edge as a second check; the shared services still return it for the web app.

## Sign-in

- `POST /mcp` requires an OAuth 2.1 bearer token. Approval is automatic, because the data is public: no login screen and no account. Discovery is at `/.well-known/oauth-authorization-server` and `/.well-known/oauth-protected-resource`; registration, authorization and token endpoints are under `/mcp/oauth/`.
- An access token lasts one hour. A refresh token lasts 30 days and every use gives a new one, so a connection in use does not end. Client ids, access tokens and refresh tokens are signed with keys derived from `MCP_JWT_SECRET` and nothing about them is stored, so they survive a restart. Changing the secret ends all of them.
- A refresh token is bound to its client. No used ones are stored, because it gives nothing a new sign-in would not give: the data is public.
- Authorization codes work once and are the only thing kept in memory, for one minute and with a cap.
- `OAuth/RedirectUri.ts` allows a `redirect_uri` only for HTTPS hosts in `MCP_ALLOWED_REDIRECT_HOSTS` (default `claude.ai,claude.com`, subdomains included) and HTTP loopback callbacks (`localhost`, `127.0.0.1`, `[::1]`, any port) for installed clients. It is checked at `/register` and `/authorize`, so the flow cannot serve as an open redirect. Other web assistants can therefore not connect.
- A person whose sign-in cannot go on sees a page that says what to do, in Czech or English; a client gets JSON.
- `--stdio` mode never touches OAuth.
- `/.well-known/oauth-*` is served by this process through a separate Traefik rule (`kreditozrouti-mcp-${PROJECT}-wellknown`). `GET /mcp/health` exists because Traefik routes only `PathPrefix(/mcp)` here, and the blackbox probe goes through Traefik.

## Limits

Per minute, counted in memory in `Limits/limitRequests.ts` before dispatch. Every message of a JSON-RPC batch counts.

| What                                    | One sign-in | One address |
| --------------------------------------- | ----------: | ----------: |
| Conflict checks and timetables together |          20 |          30 |
| All requests                            |         100 |         300 |
| OAuth requests                          |           - |          30 |

The strict limit counts every tool defined with `runsSolver: true`; `defineTool()` requires the field. `Limits/SolverQueue.ts` lets these tools take turns: between two searches the server answers everybody else, every address has its share of computing time, and when too many questions wait, the next one is refused with a message. The numbers are in that file. An IPv6 address counts as its /56 network.

A request with more than 20 messages gets one short error. Refused requests count for the address too.

Web assistants call from the servers of their provider, so students share an address; the lower limit therefore counts the sign-in. The limit of the address is for all its sign-ins together. A refused tool call is answered as a tool error with the seconds to wait, other requests with a JSON-RPC error and 429.
