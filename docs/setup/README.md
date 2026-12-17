# Manual setup

- [Gmail SMTP](GMAIL.md) - optional API email credentials and verification
- [DNS and HTTPS](DNS.md) - app hostnames and TLS checks

Keep credentials in an untracked local `.env` or GitHub environment secrets ([Secrets and config](../runbooks/secrets-and-config.md)). The Infrastructure repository owns Traefik, its Cloudflare token and the shared observability stack.
