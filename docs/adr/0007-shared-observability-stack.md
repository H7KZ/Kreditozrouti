---
status: accepted
date: 2026-12-17
---

# Observability is one shared stack; this repository ships a bundle

Amends the per-repository monitoring stack and the ingress modes of [ADR 0006](0006-repository-standard-and-ingress-modes.md).

Every project on the VPS ran its own Prometheus, Loki, Alloy, Grafana, Alertmanager and Umami, and the repository carried an unused
standalone Traefik. That cost about 800 MB of the host's 7.7 GiB and four copies of the same software to upgrade. The
[ops tooling plan](https://github.com/H7KZ/Ohlidame/blob/main/docs/plans/2026-12-ops-tooling-setup.md) (decision D11) replaces them with one stack owned by the
Infrastructure repository.

## Decision

- The stack (target `observability`, Compose project `observability`) is Infrastructure's. Grafana is `grafana.jankominek.com`, Umami
  is `umami.jankominek.com`, both behind Cloudflare Access. Alerts go to Discord through one Alertmanager, routed by `project`.
- This repository keeps `deployment/observability/` (Prometheus and Loki rules with promtool tests, Grafana dashboards) and the
  **Deploy Observability** workflow, which installs the bundle with `sudo /opt/observability/bin/install-bundle kreditozrouti <tarball>`.
  Every rule selects `project="kreditozrouti"`; dashboards use the datasource uids `prometheus`, `loki-kreditozrouti` and `umami`.
- Containers that expose metrics join the external network `observability-network`; the old `kreditozrouti-monitoring-network` is gone.
- The same-origin `/stats` (tracker script and collection endpoints only) and `/faro/collect` routes stay on `kreditozrouti.cz` and
  point at the shared stack. The Umami UI is never served from this host.
- `deployment/monitoring`, `deployment/ingress`, the `monitoring` and `ingress` toolkit targets, the `umami-retention` job and the
  `umami-postgres` backup component are removed. The Umami database is backed up by Infrastructure.
- The database and Redis UIs are Adminer (`/ops/db`) and RedisInsight (`/ops/redis`) inside the production Compose project, behind
  Cloudflare Access and a Traefik basicAuth (`OPS_BASIC_AUTH`). Adminer offers only this project's MySQL.

## Consequences

- A project can be split out later: its bundle, its Loki tenant and its Umami team move with it.
- The rules here depend on labels and probes the shared Alloy produces. Stack-level and host-level alerts are Infrastructure's.
- Rules cannot be tested against the live stack from this repository; `validate.sh` runs promtool unit tests and checks the contract.
