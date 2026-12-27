# Web stores

Pinia stores in `apps/web/src/stores/` own application state. UI components read stores and call their actions; services make API requests. Use the source for exact action signatures.

| Store                        | Owns                                                              |
| ---------------------------- | ----------------------------------------------------------------- |
| `filters.store.ts`           | Course filters, planned semester, timetable-derived exclusions    |
| `courses.store.ts`           | Fetched courses, facets, pagination, expanded rows                |
| `timetable.store.ts`         | Selected units, conflicts, course statuses, timetable persistence |
| `schedule-slots.store.ts`    | Up to five named local schedules and the active slot              |
| `wizard.store.ts`            | Faculty, entry year, study plans, wizard progress                 |
| `wizard-data.store.ts`       | Study plan and faculty data fetched for wizard steps              |
| `completed-courses.store.ts` | Completed course identifiers and wizard step filters              |
| `ui.store.ts`                | List/timetable view and other display preferences                 |
| `drag.store.ts`              | Active grid drag selection                                        |
| `alerts.store.ts`            | Global notification queue                                         |
| `announcer.store.ts`         | Screen-reader announcements                                       |
| `feedback.store.ts`          | Optional prompt eligibility and submission state                  |

## Key dependencies

- `courses.store.ts` reads filters, wizard selections, and selected timetable times. It calls `courseService.ts` for results.
- `timetable.store.ts` writes selected timetable times to `filters.store.ts`. It must not import `courses.store.ts`: course completeness uses unit-type snapshots saved with each selection.
- `wizard.store.ts` coordinates `wizard-data.store.ts` and `completed-courses.store.ts`.
- `schedule-slots.store.ts` loads saved units into `timetable.store.ts` and records successful saves through `feedback.store.ts`. The feedback store imports no other store.
- Nothing watches the filters: the caller that changes one resets `offset` and calls `coursesStore.fetchCourses()`. Filter setters do not fetch.

## Persistence

`apps/web/src/constants/storage.ts` defines the browser storage keys. The timetable, named schedules, wizard, UI preferences, optimizer constraints, and feedback prompt state are local. `locale` is a separate plain key. Wizard data and fetched course results are loaded from the API when needed.

`apps/web/src/utils/localstorage.ts` is the only code that touches the storage:

| Situation                                   | What happens                                                                                             |
| ------------------------------------------- | -------------------------------------------------------------------------------------------------------- |
| Storage is blocked or full                  | Values stay in memory, saving returns `false`, and one lasting message offers to share the timetable     |
| A value is damaged                          | `storedShapes.ts` drops only the damaged items; the raw text is kept under `<key>:broken`                |
| A value has a newer `version`               | It is never overwritten; this tab works from memory and says that it does not save                       |
| Another tab changed the timetable           | The timetable and the named schedules load the change, and one message says so if the student can see it |
| Another tab wrote, but this one has unsaved | This tab keeps its own values                                                                            |

`useStorageNotices()` in `App.vue` turns these situations into messages. The wizard and the completed courses share one key, so both are saved by `wizard.store.ts`.

The course list asks again by itself only while it is open: `courses.vue` calls `closeList()` when it goes away. A new request takes back the one before it.

The app hydrates persistent stores in `apps/web/src/index.ts`. See [Timetable](TIMETABLE.md) for conflict and status rules.
