---
status: accepted
date: 2026-12-26
---

# One shared breaker decides when InSIS is left alone, and visitors share a refresh budget

[ADR 0002](0002-global-insis-rate-limit-not-a-concurrency-knob.md) bounds how fast we ask InSIS. It says nothing about
when to stop asking, and nothing about who may use the limit up. This decision adds both.

## The breaker

All replicas share one state in Redis (`InSISBreakerService`). While it is paused, nobody asks InSIS.

| What InSIS does                                                            | What we do                                                                                                                          |
| -------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------- |
| 429 or 503 with `Retry-After`                                              | Wait exactly that long, at most 7 days. When the test after it gets the same answer, wait the longer of that and our own next pause |
| 429 without it                                                             | Pause one minute, then longer                                                                                                       |
| 403                                                                        | Pause one minute, then test the catalog                                                                                             |
| Five different unusable pages in a row, without a usable one between       | Test the catalog at once, at most once a minute; pause only when that fails too                                                     |
| 50 different bulk courses in a row are unusable, whatever the catalog says | Hold back courses in bulk: one minute, then one of them as a test, then longer as below. One good course page ends it               |
| The test after a pause fails                                               | Pause four times longer than before: 1, 4, 16, 64, 256, at most 360 minutes                                                         |
| The test passes                                                            | Go on; the next pause is a short one again, unless InSIS had limited our rate                                                       |

An unusable page is anything but the page we asked for: an error, a redirect, a timeout, a login or maintenance page, a
page without the fields every such page has.

**Pages are counted, not failures, and only the catalog decides.** A visitor can ask for any course at any time, and
some course pages are broken or closed for good. If failures of such pages could pause scraping, one visitor could stop
it for everybody. So the test is always the catalog search form, which is public and always there.

**A 403 or a login page for one course** may also be about that course only. Our fixtures show that InSIS answers "does
not exist or its syllabus is not public" on an ordinary page, but not that this is its only answer for a restricted
course. So a 403 stops everybody for one minute. When the catalog then works, further 403s within the hour only count as unusable
pages, so restricted courses cost at most one minute an hour. A login page counts like any other unusable page.

**Closed course pages stop only the bulk.** The catalog can work while every course page is closed; a full scrape would then
ask for each of its 2,200 courses three times or more. So a second pause looks at the course pages themselves. It counts
only courses a scrape queued, and holds back only those: visitors choose the course, so theirs can end this pause but
never start it, and their budget below already bounds them. The number is 50 because a false stop must not happen: with
every fifth page broken, and even with every second, a run of 50 does not occur in a scrape. Only first tries count, since
the repeats of the broken pages come one after another when the rest of the scrape is done. Measured at a local stub
with 600 courses and closed course pages, over 24 hours: 60 requests instead of 1,801 for a login page or a redirect, 63
for a 403, 118 for an error 500, which is asked for twice each time.

**Redirects are not followed.** The HTTP library would send the next request without a token. No page we read is known to
redirect; one that does shows as status 3xx in `scraper_insis_responses_total`, with its target in the log.

**Requests per page:** two tries per job attempt and three attempts, six at most (`packages/core/src/queue/retry.ts`).

Considered and not taken:

- _A breaker per replica:_ each one would have to be refused by itself.
- _Testing with the next job:_ the next job can be the broken page that caused the pause.
- _BullMQ's own `rateLimit()`:_ it stops the queue, but not the requests a running discovery job still has to send.

## The refresh budget

InSIS gets at most 4 requests a second, 2,400 in ten minutes and 345,600 a day. A refresh reads two pages.

| Limit                | Value                  | Why                                                                                                             |
| -------------------- | ---------------------- | --------------------------------------------------------------------------------------------------------------- |
| One visitor          | 3 in 10 min            | As before. IPv6 counts per /64, because one home has that many addresses                                        |
| One course           | 1 in 10 min            | As before. A course scraped in the last 10 minutes is answered from the stored row and costs nothing            |
| All visitors, 10 min | 150 (300 requests)     | 12.5 % of the limit. A full catalog scrape of about 4,000 requests then takes 19 minutes instead of 17          |
| All visitors, a day  | 3,000 (6,000 requests) | 1.7 % of the limit, one and a half catalog scrapes; enough to refresh each of the 2,200 courses on one busy day |

When every page fails, a refresh costs six requests: 900 in ten minutes, still 37.5 % of the limit, and the breaker ends
that much earlier. The visitor's limit is checked first, then the course, then the two shared ones; a refusal by a later
one does not use up the course.

## Consequences

- While InSIS refuses us, a full scrape sends about 20 requests a day instead of thousands. Jobs wait in `delayed`, so
  alerts must look at `scraper_insis_breaker_open`, not at failed jobs or the queue length.
- To end a pause by hand, delete `scraper:insis:paused`; the next request is then the test.
- If InSIS closes only the course pages, or changes their layout, the scrape of courses stops after about 50 of them and the
  same alert fires. Study plans and visitors' refreshes go on.
- An operator who repeats more than 50 broken courses with `retry-failed` starts such a pause too. The next good course page
  ends it.
- If the title of the catalog page changes, a pause cannot end. The catalog scrape would fail the same day anyway.
- When the shared budget is spent, nobody can refresh by hand until it is free again. Scheduled scrapes are not affected.
