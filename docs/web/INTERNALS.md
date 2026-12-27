# Web internals

## API and shared code

`apps/web/src/api.ts` creates the Axios client. Its base URL is `VITE_API_URL` or `/api`, and its response interceptor reports errors through `alerts.store.ts`, in the words `utils/apiError.ts` picks by what the visitor can do about them. When a connection breaks, `utils/networkRetry.ts` repeats a read up to three times; a new search sent as POST has to be listed there. Lost scripts and stylesheets are handled by the inline `asset-recovery` script in `index.html`: it downloads the files of the page into the browser cache, then reloads, at most five times a minute. It leaves the page alone while the site cannot be reached or answers 5xx. `quietApi` is the same client without the interceptor, for optional data such as Studolog ratings and for forms that show their own errors. `apps/web/src/services/` wraps course, study-plan, optimizer, share, bug report, and calendar requests. UI code should use these services through stores or composables.

The web app imports DTOs and domain types from `@kreditozrouti/types`. Browser-safe runtime functions come from `@kreditozrouti/core`. It must not import API runtime modules, core database or service modules, or the Node-only logger.

## Localization and routing

`apps/web/src/i18n.ts` configures Czech and English translations from `apps/web/src/locales/`. Component setup uses `useI18n()`; stores use `i18n.global`. `unplugin-vue-router` derives routes from `apps/web/src/pages/`, including localized public docs and the shared-timetable route.

## Utilities and constants

- `apps/web/src/utils/timetable.ts` re-exports shared conflict, completeness, and campus functions from core.
- `apps/web/src/utils/markdown.ts` renders scraped Markdown through `marked` and DOMPurify, which keeps text formatting only: no images, forms, styles or classes. Use `renderMarkdown()` before passing untrusted content to `v-html`.
- `apps/web/src/utils/settings.ts` reads what a container may set (addresses of Faro, the Umami site, version) from `<meta>` tags of the page. Never put such a value into a script: scripts are cached for a year under names made from their content.
- `apps/web/src/utils/localstorage.ts` centralizes guarded browser-storage access. `apps/web/src/constants/storage.ts` names app keys.
- `apps/web/src/utils/day.ts` converts days. The calendar file comes from `@kreditozrouti/core/domain/ical`, which the calendar link of the API uses too.
- `apps/web/src/constants/timetable.ts` defines weekday order, grid times, and drag measurements. All stored times are minutes after midnight.

## Telemetry

`apps/web/src/analytics.ts` loads self-hosted Umami only when `VITE_UMAMI_WEBSITE_ID` is set. It removes query strings and redacts shared-timetable IDs from URLs. `apps/web/src/faro.ts` initializes browser error and Web Vitals reporting only when `VITE_FARO_COLLECTOR_URL` is set. Faro also redacts share URLs; session tracking and console capture are disabled.

## Accessibility and metadata

The app uses `announcer.store.ts` and `ScreenReaderAnnouncer.vue` for dynamic result announcements. Pages set metadata through `@unhead/vue`. Check the relevant component when changing keyboard behavior, labels, or SEO text.
