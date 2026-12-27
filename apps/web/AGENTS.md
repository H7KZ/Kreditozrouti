# Web - AGENTS.md

> Full reference: [docs/web/](../../docs/web/README.md)

---

## Layers

```
Pages (src/pages/ - file-based routing via unplugin-vue-router)
  └── Components (src/components/)
        └── Stores (src/stores/)           <- state source of truth
              └── Composables (src/composables/)
                    └── Utils (src/utils/) <- pure functions, no reactivity
                          └── Services (src/services/) <- only files that call api.ts
```

## Path Aliases

| Alias                   | Resolves to                         | Rule                             |
| ----------------------- | ----------------------------------- | -------------------------------- |
| `@web/*`                | `./src/*`                           | Local web files                  |
| `@kreditozrouti/core/*` | `../../packages/core/src/*`         | Browser-safe runtime values only |
| `@kreditozrouti/types`  | `../../packages/types/src/index.ts` | Shared DTO and domain types      |

---

## Critical Invariants

**Store dependency rule:** `timetable.store` must NOT import `courses.store`. Completeness checking reads
`snapshotAvailableTypes` (set at `addUnit()` time from the full course object) - no live lookup needed.

**Fetching after a filter change:** nothing watches the filters. Whoever changes one calls `coursesStore.fetchCourses()`, after
setting `offset` to 0. Filter setters must NOT fetch themselves, so several changes make one request. A newer request wins
over an older answer.

**Semester:** `filtersStore.period` (null = all semesters) is the planned semester. Anything that looks for courses passes it
to the API, and anything that needs dates uses the period stored in the timetable units, never the wizard's entry semester.

**Removing something from the timetable** goes through `withUndo()` from `useTimetableUndo`. Dialogs use `AppDialog` or
`ConfirmDialog`, so focus, Escape and scroll locking behave the same.

**Look:** colors only from the `--insis-*` tokens in `packages/style/vars.css`; `theme.test.ts` checks their contrast in both
themes. Reuse the `insis-*` classes in `src/styles/insis.css`. Every page has one `<h1>` and `<main id="main-content">`.

**Scroll areas** (`overflow-*-auto`) need `relative`: hidden `sr-only` labels are absolutely positioned and otherwise stretch the
whole page.

**Copy:** both locales hold the same keys and placeholders, Czech addresses the student informally (`locales.test.ts`).

**`mergedExcludeTimes`** = manual `exclude_times` + `timetableExcludeTimes` (only when **No conflicts** is on).
The API receives the merged array; `courses.store` never builds it directly.

**Status precedence** in `timetable.store.courseStatuses`: `'conflict'` > `'campus-conflict'` > `'incomplete'` >
`'selected'`.

**Campus detection:** `getCampus(location)` splits on `/[.\-\s]/`, uppercases first token. `JM*` -> `jizni-mesto`;
`RB|NB|IB|SB` -> `zizkov`; else -> `'unknown'`. No conflict raised if either campus is `'unknown'`.

**`useSharedCourseStatusFilter()`** is a module-level singleton. Always use it (not `useCourseStatusFilter()` directly)
so `CourseStatusFilter.vue` and `CourseStatusSummary.vue` share state. Call `resetCourseStatusFilter()` on page unmount.

**`v-html` sanitization:** any `v-html` bound to scraped/user content (e.g. InSIS syllabus) MUST go through
`renderMarkdown()` from `@web/utils/markdown` (marked -> DOMPurify). Never bind `marked.parse(...)` or raw HTML to
`v-html` directly - scraped HTML is untrusted (stored XSS).

**i18n in stores:** use `i18n.global` (not `useI18n()` - composables are unavailable outside component setup):

```typescript
import { i18n } from '@web/i18n'

const { t } = i18n.global
```

**Times** are **minutes from midnight** (0-1439). `7:30` = 450, `20:00` = 1200.

**Storage** goes through `utils/localstorage.ts` only (`loadFromStorage`, `saveToStorage`, `loadText`, `saveText`): it keeps damaged
values, reports a failed save and never overwrites the data of a newer version. A shape that changes incompatibly needs a new
`version`.

**localStorage keys:**

```
kreditozrouti:timetable  -> { selectedUnits }
kreditozrouti:wizard     -> { facultyId, year, ..., completedCourseIdents }
kreditozrouti:ui         -> display preferences, see ui.store.ts
kreditozrouti:feedback   -> { submitted, dismissedAt, visitDays }
```

---

## Store Dependency Graph

```
wizard.store
  ├── completed-courses.store
  └── wizard-data.store

courses.store
  ├── filters.store
  ├── wizard.store
  └── timetable.store   (read-only: selectedTimesForExclusion)

timetable.store
  └── filters.store     (syncTimetableExcludeTimes only)
  ✗   courses.store     (FORBIDDEN - circular dep)

schedule-slots.store
  ├── timetable.store   (loadUnits on slot load)
  └── feedback.store    (registerKeyAction after successful save - one-directional)

filters.store / ui.store / drag.store / alerts.store / feedback.store - no circular deps
```

**Feedback store is a leaf:** `feedback.store` imports no other store (so it cannot create a cycle). The
schedule-slots -> feedback edge is one-directional, the same shape as stores that already call `analytics`.

---

## Key Docs

| Topic                                    | Doc                                             |
| ---------------------------------------- | ----------------------------------------------- |
| Store ownership and dependencies         | [STORES.md](../../docs/web/STORES.md)           |
| Main UI composables                      | [COMPOSABLES.md](../../docs/web/COMPOSABLES.md) |
| Conflicts and timetable behavior         | [TIMETABLE.md](../../docs/web/TIMETABLE.md)     |
| API client, i18n, and supporting modules | [INTERNALS.md](../../docs/web/INTERNALS.md)     |
