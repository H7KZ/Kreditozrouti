# Code and documentation conventions

Status: **accepted** (2026-12-03). Enforced by ESLint and `pnpm conventions` ([`scripts/check-conventions.mjs`](../../scripts/check-conventions.mjs)), which runs in `pnpm verify` and CI.

Applies to TypeScript, Vue, JavaScript, shell, YAML, config and developer Markdown. Other rules, such as the import boundaries, the time encoding and the commit convention, are in the root [`AGENTS.md`](../../AGENTS.md).

## Comments

- A comment says why, or states a constraint the code cannot express. It never restates the code, narrates history ("moved from", "no longer", "replaces X") or addresses a reviewer.
- Prefer a precise name, a small function, a named constant or a type over a comment.
- Keep comments short: one or two lines is the norm. No banners, path headers (`// apps/x/y.ts`) or section markers.
- No commented-out code. No `TODO` or `FIXME` without an issue link.
- Comments may state numbers that are defined elsewhere only if they cite the source; otherwise they drift. Prefer naming the constant.

Enforcement: review. Lint cannot judge why against what.

## Doc comments

- TSDoc on every top-level export of `packages/core`, `packages/logger` and `packages/types`. It says what the name and types do not: what it is for, who produces or consumes it, units, invariants. First sentence states what it is or does.
- Derived aliases need none; the declaration they derive from carries the doc: Kysely row types (`Selectable<FacultyTable> & ...`, `Insertable<...>`), value unions (`(typeof DayValues)[number]`) and instantiations of a generic from the same file (`CourseWithRelations`).
- Do not copy numbers, schedules or consumer lists into a doc comment; they drift. Name where the value lives. `@param`, `@returns`, `@throws` only when the signature does not make them obvious; `@example` only for non-obvious use.
- Never a doc comment that repeats the name (`/** Toggle collapsed state */` on `toggleCollapsed`).
- Apps (`apps/*`) are leaf deployables: document an export there when its behaviour is not obvious, not by default.

Enforcement: `pnpm conventions` flags a top-level export of those packages without a doc comment (re-exports and derived aliases skipped). Review judges whether the doc says more than the name. `eslint-plugin-jsdoc` was not added: its required-doc rule cannot exempt derived aliases.

## Record ids

No ADR, plan, ticket, chunk or issue ids in code, tests, config or scripts. Write the reason in words; decision records are found from the [docs index](../README.md). Links to external standards (RFC, vendor docs) are fine. `AGENTS.md` files and docs may cite ADRs.

Enforcement: `pnpm conventions` flags `ADR 0003`, `SEC-12`, `ticket 7`, `chunk 3`, `plan C12`, `issue #45` in comments and string literals of code, and in config and scripts.

## Typography

ASCII punctuation in code, comments, config, scripts, commit messages and developer docs: `...` not `…`; a hyphen, colon or parentheses instead of `—` or `–`; straight quotes; `->` not `→`; `x` not `×`; plain spaces only. Files are UTF-8 without BOM, and no file holds mojibake (UTF-8 decoded as Windows-1252, such as `â€`).

Allowed to keep their characters:

- User-facing copy: `apps/web/src/locales/`, `apps/api/src/I18n/`, `apps/web/src/pages/docs/`, `apps/web/src/legal/`, `apps/web/index.html`, `apps/web/public/`, Vue template text and page meta, and string literals shown in the UI.
- Text an AI client reads as product copy: MCP tool, resource and prompt descriptions in `apps/mcp/src/`.
- Exact domain text, such as Czech assessment strings in `packages/core/src/domain/assessment.ts`.
- Fixtures (`fixtures/`), Grafana dashboards, vendored toolkit files, `pnpm-lock.yaml`, `docs/dev/`, `docs/archive/`.
- Box-drawing characters in Markdown code blocks (directory trees).

Enforcement:

- ESLint `no-irregular-whitespace` with strings, comments, templates and regular expressions covered, in every package.
- `pnpm conventions` checks comments in code (from a full TypeScript parse, so string literals are untouched), every line of developer Markdown, YAML, shell, Python and config outside the allowed paths, BOMs in code, and mojibake in every checked file, strings included.

## The checker

`pnpm conventions` runs `node scripts/check-conventions.mjs --strict --list` (also in CI). Without flags the script prints counts per area and rule; `--list` prints every finding as `path:line rule: match`; `--strict` exits 1 on any finding. Repository-relative path prefixes limit the scan: `node scripts/check-conventions.mjs --list packages/types`.

Opt-out: a line containing `conventions: allow` is skipped; for a missing doc comment, put it in a comment directly above the export. Use it only for a real exception and say why on the same line.

## Naming and structure

What the repository does; follow it in new code.

| Area                         | Folders                                     | Files                                                                                                                            |
| ---------------------------- | ------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------- |
| `apps/api`, `scraper`, `mcp` | PascalCase (`Services/`), except `clients/` | PascalCase modules (`CoursesController.ts`); lowercase entry files (`index.ts`, `app.ts`, `metrics.ts`)                          |
| `apps/web`                   | lowercase                                   | Components PascalCase; composables and utils camelCase (`useX.ts`); stores `kebab-case.store.ts`; pages lowercase (file routing) |
| `packages/*`                 | kebab-case (`course-search/`)               | camelCase, or PascalCase for service classes                                                                                     |
| Migrations                   | -                                           | `YYYYMMDDHHMMSS_snake_name.ts`. The three oldest use `000N_`. Never rename: names are stored in the database.                    |
| Tests                        | `src/Tests/` in `api` and `scraper`         | Next to the code (`*.test.ts`) in `web`                                                                                          |
| Developer docs               | lowercase                                   | Reference pages `UPPER_CASE.md`; runbooks and ADRs `kebab-case.md`                                                               |

`clients/` and the two test layouts stay as they are: renaming churns imports for no reader gain. File names are checked by `unicorn/filename-case`.

Error handling, logging and configuration patterns are described per package in the area `AGENTS.md` files and [API internals](../api/INTERNALS.md).

## Documentation

Docs are split by purpose and indexed from [docs/README.md](../README.md):

| Purpose     | Where                                                                                                |
| ----------- | ---------------------------------------------------------------------------------------------------- |
| Tutorial    | [engineering/SETUP.md](SETUP.md)                                                                     |
| How-to      | [runbooks/](../runbooks/README.md), [setup/](../setup/README.md), [CONTRIBUTING.md](CONTRIBUTING.md) |
| Reference   | `api/`, `scraper/`, `web/`, `mcp/`, `shared/`, `scripts/`, [DOMAIN.md](../DOMAIN.md), this page      |
| Explanation | [architecture/](../architecture/README.md), [adr/](../adr/)                                          |
| Background  | [archive/](../archive/README.md), `dev/research/`                                                    |

- One purpose per page. Short sentences, active voice, no filler or marketing tone. Same typography as code.
- Every relative link must resolve: `pnpm conventions` checks all tracked Markdown.
- Agent instruction files (`AGENTS.md`; each `CLAUDE.md` and `.gemini/GEMINI.md` only imports one) hold what an agent cannot derive from the code: invariants, commands, traps. One imperative line per rule; long explanations live in the docs and are linked.

## Results of the 2026-12 pass

| Measure                                                 | Before |  After |
| ------------------------------------------------------- | -----: | -----: |
| ADR ids in code and config                              |      9 |      0 |
| Non-ASCII punctuation in code comments                  |    120 |      0 |
| Non-ASCII punctuation in developer-facing strings       |      6 |      0 |
| Non-ASCII punctuation in developer docs and config      |     36 |      0 |
| UTF-8 BOMs in code                                      |      5 |      0 |
| Banner, path-header and section-marker comments         |     34 |      0 |
| Doc comments that only repeat the name                  |     18 |      0 |
| Commented-out code                                      | 1 file |      0 |
| Exported `packages/core` declarations with TSDoc        | 43/100 | 69/100 |
| Undocumented `packages/core`, `types` exports (checked) |    200 |      0 |
| Exported `packages/logger` declarations with TSDoc      |    0/5 |    5/5 |
| Packages without a lint target                          |      1 |      0 |
| Root `AGENTS.md` size, tokens (about 4 bytes each)      |  ~2370 |  ~1640 |
| `apps/api`, `mcp`, `scraper` `AGENTS.md` together, KB   |   15.3 |   12.6 |

The checked count excludes 46 derived aliases. A follow-up pass documented the 29 core and 125 types exports the checker found, and added the mojibake rule.
