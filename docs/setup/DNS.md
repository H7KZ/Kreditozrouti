# DNS and HTTPS setup

This repo defines the app routes. Traefik, `public-network` and the Cloudflare DNS-01 certificate resolver come from the Infrastructure repository (coordinate origin and certificate changes there). Grafana and Umami are the shared observability hosts `grafana.jankominek.com` and `umami.jankominek.com`, also Infrastructure's.

## Records and routes

Point these names at the ingress origin with suitable `A`, `AAAA`, or `CNAME` records. Proxy HTTP and HTTPS traffic through Cloudflare. Add an `AAAA` record only if the origin serves IPv6. [Cloudflare proxy status](https://developers.cloudflare.com/dns/proxy-status/)

| Host               | Routes declared here                                                                                                                                                                       |
| ------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `kreditozrouti.cz` | Web `/`, API `/api`, MCP `/mcp` and OAuth discovery, Faro `/faro/collect`, Umami tracker `/stats/...` (script and collection endpoints only), database UI `/ops/db`, Redis UI `/ops/redis` |

App routes come from the [production](../../deployment/production/docker-compose.production.yml) Compose file; The `/stats` and `/faro` routes are declared on the web service there and point at the shared stack. Cloudflare Access must cover `kreditozrouti.cz/ops`; the routes also carry a Traefik basicAuth (`OPS_BASIC_AUTH`). Set each app environment's GitHub `DOMAIN` variable to its host. Path routes need no separate DNS records. This repo does not declare a `www` host router.

## TLS

The app asks Traefik for the `letsencrypt` certificate resolver. Whichever Traefik runs must configure it with Cloudflare DNS-01 access (`CF_DNS_API_TOKEN`, held by Infrastructure); DNS-01 creates temporary `_acme-challenge` TXT records. [Let's Encrypt DNS-01](https://letsencrypt.org/docs/challenge-types/)

Use Cloudflare **Full (strict)** after Traefik presents a valid origin certificate for these hosts. An invalid origin certificate can produce HTTP 526. [Cloudflare Full (strict)](https://developers.cloudflare.com/ssl/origin-configuration/ssl-modes/full-strict/)

## Verify

1. Confirm Cloudflare is authoritative and the record is proxied. A public lookup of a proxied host returns Cloudflare addresses. [Cloudflare nameservers](https://developers.cloudflare.com/dns/zone-setups/full-setup/setup/)
2. Open `https://kreditozrouti.cz/` and check `https://kreditozrouti.cz/api/health`.
3. For certificate failure, inspect the Traefik resolver and Cloudflare token ([Troubleshooting](../runbooks/troubleshooting.md#routes-and-tls)). If the host works but one path fails, inspect that route's Compose labels and service.
