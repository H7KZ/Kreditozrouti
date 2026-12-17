# Split to own server

Use this when Kreditozrouti moves to a server of its own. This repository has no ingress and no observability stack
([ADR 0007](../adr/0007-shared-observability-stack.md)), so a dedicated server needs the Infrastructure repository's stacks first.

1. Build the server with the Infrastructure repository (host, toolkit, `traefik`, and, if you want dashboards and analytics there,
   `observability`; its project split procedure covers moving the Loki tenant, Prometheus history and the Umami team).
2. Run [Fresh server](fresh-server.md) for this repository: secrets, first deploy, restore from B2 and DNS cutover.
3. If the new host runs its own observability stack, point **Deploy Observability** (the `SSH_*` secrets) at it and dispatch it once.
4. Host-wide singletons (`MAINTENANCE_AT`, the Cloudflare origin firewall) are declared by exactly one repository per host.
   Infrastructure declares them; keep them commented out in `deployment/toolkit.conf` here.
5. Leave the old host as it was until the new server serves traffic and a backup taken there has been verified.

## Verify

The new server answers `https://kreditozrouti.cz/api/health`, `systemctl list-timers 'toolkit-*'` lists the expected timers, and
`deployment/toolkit doctor` has no `fail` lines.
