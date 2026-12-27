---
status: accepted
date: 2026-12-26
---

# An api replica stays in the router while MySQL or Redis is away

Traefik skips unhealthy containers, and all replicas use the same MySQL and the same Redis. A healthcheck that asks them would
take every replica out at once. Yet share and calendar links need only Redis, and searches can do without it, so each part of the
site should stop only for the store it needs.

- **`/serving`** answers for the process alone: 200, or 503 once it has been told to stop. The container healthcheck and Traefik
  use it.
- **`/ready`** tells people and alerts whether MySQL and Redis answer. Nothing routes by it.
- **A request that needs a store that is away** gets a 503 with `Retry-After`. The rest is served.
- **A release that cannot reach its stores is still refused.** The api listens only after it has migrated MySQL and reached
  Redis, and exits otherwise, so its container never becomes healthy and the deploy gate rolls back.
- **Stopping:** Traefik does not react to a container that was told to stop, only to one that is gone. So it asks each replica
  every 2 seconds. A stopping replica says 503 at `/serving`, serves on for 5 seconds, and then closes.

## Requests and Redis

Requests use their own Redis client, which gives up after 300 ms. The queues keep a client that waits. What each limit does without
Redis is one table, `apps/api/src/Config/limits.ts`: writes that need Redis are refused with 503, everything else is counted in the
process. 429 is only for somebody who asked too often.

## Requests and MySQL

Each replica works on a few searches at once and lets the others wait in order, so that every answer comes before the browser
gives up after 10 seconds, with a 503 if need be. Everybody may wait the full time: refusing newcomers earlier turned away more
people than it helped. The numbers are in `apps/api/src/Utils/capacity.ts`.

## The visitor's address

`API_TRUSTED_PROXY_HOPS` (and `MCP_TRUSTED_PROXY_HOPS` of the MCP server) is the number of proxies that append to `X-Forwarded-For`: 2 in production (Cloudflare, Traefik), 1 by
default, 0 in local runs. IPv6 visitors are counted per /64, because one connection gets that many addresses.

## Considered options

- **Leave the router when MySQL is away.** Rejected: all replicas leave together, so nobody is served better and the links that
  need only Redis break too.
- **Leave the router only when both stores are away.** Rejected: a 503 from the api says more than one from the router.
- **List the networks of the proxies** instead of counting them. Rejected: Cloudflare's list changes, and Traefik already
  keeps it. A forgotten update would count all visitors of one Cloudflare address as one.
- **Wait a fixed time before closing, without the active check.** Rejected: Traefik would send requests until the last moment.

## Consequences

- `docker ps` shows a healthy api during an outage of a store. Look at `/ready`.
- A crash still loses the requests the replica was working on, and those that arrive in the next seconds.
- The hop count must change together with the proxies.
