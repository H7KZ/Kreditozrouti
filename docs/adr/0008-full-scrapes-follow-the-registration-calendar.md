---
status: accepted
date: 2026-12-19
---

# Full scrapes follow the registration calendar, and the gap sweep is per semester

In December 2026 most summer-semester courses were missing. Nothing had failed: the full scrapes ran only in fixed
months, and the gap sweep counted a course as present when it had a row for any semester, so a course known from the
winter was never looked up for the summer.

- **Full scrapes** (study plans, then the catalog) run daily from two weeks before a course registration opens until two
  weeks after it closes, read from the InSIS academic calendar we already scrape. Fixed months remain only as the
  fallback for a missing calendar.
- **The gap sweep** runs all year and compares study plan courses with the rows of the period being planned.
- **Plan links** point to the newest row of a course. Winter used to win over summer within an academic year, which hid
  the summer row of a course taught in both.

## Consequences

- Between registrations, known courses are not refreshed on a schedule; a student can refresh one course by hand.
- The tail of two weeks covers most of the enrolment rounds that follow a registration. The last changes to enrolments
  (about ten more days) are outside it.
- `missing_count` of the sweep is never zero, because it includes courses not taught in the period. It is not an alert.
- The cost to InSIS is bounded as before by the global rate limit
  ([ADR 0002](0002-global-insis-rate-limit-not-a-concurrency-knob.md)).
