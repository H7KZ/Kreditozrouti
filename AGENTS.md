# AGENTS.md

## Tests

This repository is agent-first: write and update the tests for what you change, without asking. Test behaviour that can
break (parsing, scheduling, conflicts, filters, request validation), not wiring or copies of the implementation. A bug
fix comes with a test that fails without it. Tests run offline; never call InSIS, Studolog or another live service.
What only a real MySQL or Redis can answer (SQL, locks, migrations, expiry) goes to `src/Tests/db/` of the api or the
scraper, run with `pnpm test:db`. What only a browser can answer (a whole journey, the browser storage, two tabs) goes to `e2e/tests/`, see
[setup](docs/engineering/SETUP.md). Both need Docker and run on pull requests, not in `pnpm verify`.

## Token Discipline

**Planning sessions** - When asked to plan, design, or explore architecture:

- Stay read-only. Do not edit files.
- Scope exploration to the specific module/area named. No broad codebase tours unless explicitly asked.

**Feature sessions** - Before starting any feature implementation:

- State which files/modules you expect to touch.
- If scope needs to expand beyond what was stated, stop and ask before proceeding.

**Small fix sessions** - When asked to fix something specific:

- Read only the file (s) explicitly named.
- Do not explore related files "just in case".
- One file in, one fix out.

**Session boundaries** - After completing a feature session:

- Remind the user to run `/clear` before starting a new unrelated task.
- Small fixes involving 2 files or fewer can chain without clearing.
- Anything touching more than 2 files triggers the `/clear` reminder.

---

Kreditožrouti is a course scheduling system for VŠE students. It scrapes InSIS and presents a filterable timetable UI.

Area-specific instructions live in `apps/api/`, `apps/web/`, `apps/scraper/`, `apps/mcp/`, `deployment/`, and `scripts/` as `AGENTS.md`.
Read the relevant file before changing that area. Codex sessions started at the repository root do not automatically
load nested `AGENTS.md` files. Each sibling `CLAUDE.md` imports its `AGENTS.md`; `.claude/CLAUDE.md` imports this file.

---

## Essential Commands

```bash
  make install           # Install all dependencies
  make dev               # Start MySQL + Redis, then run app and shared-package watchers on the host
  make up                # Start the full local Compose stack behind Traefik
  pnpm verify            # Run lint, conventions, boundaries, tests, type-check, and builds
  pnpm verify:affected   # Same, but only packages changed vs the base branch (PR CI; set TURBO_SCM_BASE)
  pnpm test:db           # Tests on a throwaway MySQL and Redis (Docker)
  pnpm format:check      # Check formatting without writing files
```

Ports and the package layout: [setup](docs/engineering/SETUP.md), [monorepo](docs/architecture/MONOREPO.md).

---

## Critical Invariants

**Cross-package imports:**

These boundaries are checked by `pnpm boundaries` and CI.

- `packages/core/` must never import `express`, `bullmq`, `ioredis`, or any HTTP/queue runtime
- `apps/web/` never imports API runtime code, `@kreditozrouti/core/db`, or `@kreditozrouti/core/services`
- Shared DTO and queue types come from `@kreditozrouti/types`
- `apps/mcp/` uses `@kreditozrouti/core` for shared services, `@kreditozrouti/types` and `@kreditozrouti/logger`; it never imports
  from `apps/api/`, `apps/scraper/`, or `apps/web/`
- `apps/web/` and `packages/core/` never import the node-only `@kreditozrouti/logger`

**Time encoding:** all times are **minutes from midnight** (0-1439). `08:00` = 480.

**Env var prefixes:** API: `API_*` | Web: `VITE_*` (`VITE_API_URL` at build, the rest written into the page at start) | Scraper: no
prefix | Infra: `MYSQL_*`, `REDIS_*`

**Code conventions:**

- TypeScript strict mode - no `any`
- Vue 3 Composition API with `<script setup>`
- API controllers are plain namespace objects, not classes
- Conventional commits: `feat:`, `fix:`, `docs:`, `refactor:`, `chore:`

**Comments and typography** ([conventions](docs/engineering/CONVENTIONS.md), checked by `pnpm conventions`):

- Comments say why or state a constraint; never restate code, narrate history or address a reviewer.
- TSDoc on exports of `packages/*` where the name and types do not already say it; no doc comment that repeats the name.
- No ADR, plan, ticket or issue ids in code, config or scripts: write the reason in words.
- ASCII punctuation in code, comments, config, scripts, commit messages and developer docs (`-`, `->`, `...`).
  User-facing copy, translations, Czech domain text and fixtures keep their characters.
- No commented-out code; no `TODO`/`FIXME` without an issue link.

---

## Key Docs

Start at the [developer docs index](docs/README.md); package docs are linked from each area `AGENTS.md`. The published
student guide is in `apps/web/src/pages/docs/{en,cs}/`.

---

## Doc-Review Rule

After completing any task that changes code, configuration, or behavior:

1. **Identify** which developer docs describe the changed area and update those that need it.
2. **For user-visible changes**, update the relevant pages in both `apps/web/src/pages/docs/en/` and `apps/web/src/pages/docs/cs/`.
3. **Check links and routes** touched by the change, including the public sitemap when pages move.
4. **New behavior with no doc entry?** Ask: _"This change isn't mentioned in the docs - should I document it?"_

---

## AGENTS.md Update Rule

After completing any task that changes code, config, or behavior in a package:

1. **Check** the package's `AGENTS.md` - does the directory structure, an invariant, or a Key Docs reference need
   updating?
2. **Check root `AGENTS.md`** - did a cross-cutting invariant change (time encoding, env prefix convention, import
   rules, code conventions)?
3. **Update inline** - no need to ask. If something changed, fix the entry. New behavior with no entry? Add it.

---

## Encoding

Strict UTF-8 without BOM - zero tolerance for mojibake. Fix garbled characters at the byte level. Where user-facing
Vue/TS text needs non-ASCII characters, paste raw Unicode literals - no HTML entities or escape sequences.

---

## Working in This Repo

- After every change, run the Doc-Review Rule and AGENTS.md Update Rule before closing the task
- Specs, plans, and brainstorming docs go in `.superpowers/` (gitignored) - never commit them

---

## Deployment

This repository follows the shared [repository standard](https://github.com/H7KZ/Toolkit/blob/main/docs/standard.md) and
deploys through its pinned toolkit; read [deployment/AGENTS.md](deployment/AGENTS.md) before touching `deployment/` or
`.github/workflows/`.

Runbooks for each task (deploy, rollback, fresh server, secrets, dependency updates, troubleshooting, the MySQL LTS move) are
indexed in [docs/runbooks](docs/runbooks/README.md).

Invariants: release complete environments through toolkit snapshots; manual targets accept any source ref; there is no
deployed development environment (the toolkit target is `production` only); preserve retained recovery images; toolkit owns repository-wide locks. Ingress (Traefik) and the
observability stack (Prometheus, Loki, Alloy, Grafana, Umami) belong to the Infrastructure repository; this repository ships its rules and dashboards from `deployment/observability`.
