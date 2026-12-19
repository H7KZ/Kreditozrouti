# Web composables

Composable source lives in `apps/web/src/composables/`. Import from the barrel at `@web/composables` when it exports the helper; use a direct path for helpers such as the shared course-status filter. Exact arguments and return values live beside each implementation.

| Area               | Helpers                                                                                                                 | Use                                                     |
| ------------------ | ----------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------- |
| Time and slots     | `useTimeUtils`, `useSlotSorting`, `useSlotFormatting`, `useSlotMerging`, `useScheduleSummary`                           | Convert and display timetable data                      |
| Grid interaction   | `useTimetableGrid`, `useTimetableDrag`, `usePopover`, `useClickOutside`                                                 | Position blocks and handle pointer UI                   |
| Course selection   | `useCourseUnitSelection`, `useCourseRefresh`, `useCourseLabels`, `useStudologStats`                                     | Select or refresh slots and display labels              |
| Filters            | `useTimeFilterMatching`, `useFacetFiltering`, `useFilterFacets`, `useCourseStatusFilter`, `useSharedCourseStatusFilter` | Match time windows, label facets, and status categories |
| Optimizer          | `useOptimizer`, `useOptimizerBasket`, `useFitScore`                                                                     | Generate and rank timetable options                     |
| Timetable changes  | `useTimetableUndo`, `useTimetablePeriod`                                                                                | Offer undo; notice courses of another semester          |
| Export and sharing | `useICalExport`, `useScheduleExport`, `useShareTimetable`                                                               | Download calendar or image; create share links          |
| Other              | `useDebounce`, `useDebouncedFn`, `useDocsNav`, `useLocaleSwitch`                                                        | Delay UI work and build docs navigation                 |

## Rules worth keeping

- `CourseStatusFilter.vue` and `CourseStatusSummary.vue` use the module-level `useSharedCourseStatusFilter()` instance. `courses.vue` calls `resetCourseStatusFilter()` on unmount so state does not leak into a later visit.
- A composable using `onMounted` or `onUnmounted` belongs in component setup. Pure helpers such as `computeFitScores` can also run in computed state.
- Store code uses `i18n.global`; `useI18n()` is for component setup.
- `useStudologStats` shares one loader (`utils/studologLoader.ts`) across rows. Ratings arrive with the course list and `keepStudologStats` hands them to the loader; only a course the server has not looked up yet is asked for, after its row has been on screen for a moment, two at a time. A failed request pauses the queue (the client repeats only a broken connection, never a refusal). Keep it that way; Studolog's quota is small.
- `useTimetableDrag` keeps pointer behavior out of `TimetableGrid.vue`. Time selections snap to 15-minute intervals.

See [Timetable](TIMETABLE.md) for status precedence and [Stores](STORES.md) for state ownership.
