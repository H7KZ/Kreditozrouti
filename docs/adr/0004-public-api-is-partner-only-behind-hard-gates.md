---
status: accepted
date: 2026-10-05
---

# The public API is partner-only and launches behind hard gates

> Browser access was added afterwards: see [ADR 0005](0005-browser-origins-are-bound-per-api-key.md).

The public API has Consumers (named partner organisations, first Studolog) holding API Keys issued by hand. There
is no self-serve signup, and the API stays that way until the gates below pass. Self-serve would be a signup form
on the same Consumer, API Key and Plan model, not a redesign, so the door stays open.

The reason is data redistribution. The API serves InSIS catalogue data to a third party. A partner API makes
redistribution explicit, and an open one would make it unbounded. One named partner is easy to rate limit and easy to
cut off. Lecturer names are also personal data under GDPR Art. 4(1), which needs a notice and a takedown path.

## Launch gates

All must pass before the first key is issued. No timed fallback was agreed.

1. Partner terms accepted in writing.
2. Privacy notice updated for lecturer names, with a takedown contact.
3. Public visibility defaults to hidden for faculties not yet confirmed by a scrape, and the API honours
   `insis_faculties.is_schedule_publicly_visible`.
4. Quotas, the key script and `GET /v1/usage` work, and a fail-open drill passes ([ADR 0003](0003-partner-api-rate-limit-fails-open.md)).
5. VŠE or InSIS permission to redistribute scraped data.

## Gate status (2026-11-14)

| Gate                | Status                                                                                                                                                                                                                                 |
| ------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1. Partner terms    | Passed.                                                                                                                                                                                                                                |
| 2. Privacy notice   | Passed. The privacy page names lecturers as personal data, lists the partner API as a recipient and gives a takedown contact.                                                                                                          |
| 3. Visibility       | Passed. Verified locally: hidden and unconfirmed faculties return nothing on every endpoint, including lecturer course lists and course detail by id.                                                                                  |
| 4. Quotas and drill | Passed. Per-minute and daily limits, the key CLI, revocation (under 15 seconds) and `GET /v1/usage` verified locally. Fail-open drill with Redis paused and stopped: `/v1` kept answering and `partner.quota_store_failed` was logged. |
| 5. VŠE permission   | Passed. Revisit this ADR if the permission is withdrawn.                                                                                                                                                                               |

## Considered options

- Open self-serve API from day one. Rejected: no second consumer exists, and it multiplies the redistribution
  exposure and the abuse handling.
- Launch without gate 5. Rejected: reopen only with a new decision.

## Consequences

Opening the API to more partners needs a Consumer-level review of gates 1 and 2 each time.
