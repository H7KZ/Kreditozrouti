# Security incident

Use this when a secret leaked, somebody has access they should not have, data was changed or taken, or a report says so. When
in doubt, start; stopping later costs nothing. The repository owner leads and decides. Whoever notices it first does steps
1 and 2 and calls the owner.

Never write details into a public issue, a commit message or a pull request before it is fixed.

## First hour

1. **Note the time** in UTC and what you saw. Keep notes with times from now on; the questions below need them.
2. **Stop the damage** with the smallest step that works:

    | What happens                          | Step                                                                                                     |
    | ------------------------------------- | -------------------------------------------------------------------------------------------------------- |
    | A secret leaked                       | Replace it: [the table below](#a-leaked-secret)                                                          |
    | A partner key is abused               | Revoke it: `partnerKeys.js revoke <prefix>` ([partner API](../api/PUBLIC_API.md#operating-it))           |
    | A bad release                         | [Roll back](rollback-and-recovery.md#roll-back-a-release-github)                                         |
    | Somebody is inside a container        | `docker stop` it. Do not remove it: its log and file changes are evidence                                |
    | Somebody is on the server             | Contabo's firewall: allow only your address. Do not shut it down, memory is evidence too                 |
    | A GitHub account or workflow is taken | Sign out all sessions, revoke tokens, disable Actions (Settings, Actions), remove the self-hosted runner |

3. **Keep the evidence** before it rotates away, outside the server:

    ```bash
    mkdir -m 700 ~/incident && cd ~/incident
    docker ps -a --no-trunc > containers.txt
    for c in $(docker ps -aq --filter label=com.docker.compose.project=kreditozrouti); do
        docker logs --timestamps "$c" > "$c.log" 2>&1
        docker diff "$c" > "$c.diff"
    done
    # as root:
    journalctl --since '-7 days' > journal.txt
    last -Faiw > logins.txt
    ```

    The files hold addresses of visitors: copy them to an encrypted disk and delete them from the server. Container logs keep
    only the last 30 MB, Loki 14 days. Also save the audit log of GitHub (Settings, Security log) and of Cloudflare.

4. **Take a backup** if the data is still good: `bash deployment/toolkit backup run --pinned` from a
   [checkout on the server](rollback-and-recovery.md#a-checkout-on-the-server).
   If it is not, note the time of the last good one, and pin that.

## A leaked secret

Replace it first, look for abuse afterwards. A value that was public for a minute counts as known; deleting the commit or the
message does not help. "Deploy" means: set the GitHub secret, then dispatch **Deploy**
([Rotating a secret](secrets-and-config.md#rotating-a-secret)). After replacing, never roll back to an older release: it brings
the old value back.

| Secret                                               | Replace it                                                                                                                    | Then check                                                                   |
| ---------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------- |
| `SSH_PRIVATE_KEY`                                    | On the server remove the old key from `authorized_keys` at once, add a new one, set the secret                                | It equals root: treat the server as taken, see [below](#the-server-is-taken) |
| `RUNNER_TOKEN`                                       | Revoke it on GitHub (Settings, Developer settings), make a new one: this repository only, Administration read, with an expiry | GitHub security log                                                          |
| `MYSQL_PASSWORD`, `MYSQL_ROOT_PASSWORD`, `MYSQL_URI` | [Rotating the MySQL passwords](secrets-and-config.md#rotating-the-mysql-passwords)                                            | MySQL has no public port: who was on the server or in `/ops/db`?             |
| `REDIS_PASSWORD`, `REDIS_URI`                        | [Rotating the Redis password](secrets-and-config.md#rotating-the-redis-password)                                              | The same with `/ops/redis`                                                   |
| `OPS_BASIC_AUTH`                                     | New `htpasswd -nbB` line, deploy                                                                                              | Access log of Cloudflare Access for `/ops`                                   |
| `API_COMMAND_TOKEN`                                  | New value, deploy                                                                                                             | Api log for `/commands/`, unexpected scrapes                                 |
| `API_SESSION_SECRET`                                 | New value, deploy. No visitor has an account, nobody is logged out                                                            | Nothing                                                                      |
| `MCP_JWT_SECRET`                                     | New value, deploy. Assistants have to connect again                                                                           | Mcp log                                                                      |
| `API_STUDOLOG_KEY`                                   | Ask Studolog to revoke it and for a new one, deploy                                                                           | Ask them for unusual use; tell them it leaked                                |
| `DISCORD_BUG_WEBHOOK_URL`                            | Delete the webhook in Discord, make a new one, deploy                                                                         | Messages in the channel                                                      |
| `ALERT_DISCORD_WEBHOOK_URL`                          | The same, then the Toolkit's `setup-secrets.py --apply` and **Host Sync**                                                     | False alerts                                                                 |
| `BACKUP_B2_KEY_ID` / `_KEY` (writer)                 | Delete the key at Backblaze, make a new one, `setup-secrets.py --apply`, **Host Sync**                                        | New objects in the bucket. Old ones are locked and encrypted                 |
| `BACKUP_B2_READER_KEY_ID` / `_KEY`                   | The same, without Host Sync                                                                                                   | Downloads in the B2 reports. Without the age identity they are unreadable    |
| `BACKUP_AGE_IDENTITY`                                | New key pair, `BACKUP_AGE_RECIPIENT` too, `setup-secrets.py --apply`, **Host Sync**, new backup                               | With a B2 key as well, every old backup counts as read                       |
| `HC_PING_KEY`                                        | New ping key at Healthchecks, `setup-secrets.py --apply`, **Host Sync**                                                       | Missed backups hidden by false pings                                         |
| A partner key (`kz_live_...`)                        | Revoke, create a new one, send it to the partner privately                                                                    | `api_consumer_requests_total` of that partner                                |
| `CF_DNS_API_TOKEN` and others of Infrastructure      | Roll it at Cloudflare; the Infrastructure repository's runbook                                                                | DNS records, certificates issued for the domain                              |

The `BACKUP_*`, `HC_PING_KEY` and `ALERT_*` values are shared by all repositories on the server.

## The server is taken

Do not clean it. Whoever had root can have left anything. Build a [fresh server](fresh-server.md), restore the last backup from
before the first sign of the intrusion, replace **every** secret in the table, then point DNS at the new one. Keep the old
server switched off from the network until the questions below are answered.

## Whom to tell

The owner decides; this is a list of questions, not legal advice. The law (GDPR, articles 33 and 34) gives **72 hours from the
moment we know** for the authority, so answer these on the first day:

- Which data of people was reachable: addresses in logs, shared timetables, calendars, bug reports, names of lecturers,
  contacts of partners? Read, changed, lost or only possible?
- How many people, since when, until when?
- Can it harm them? If a risk is not unlikely: report to the Czech authority ([uoou.gov.cz](https://uoou.gov.cz)). If the risk is
  high, tell the people themselves, on the website, because we have no contacts.
- Does an agreement ask us to tell somebody: a partner whose key or data it was, Studolog, the school if InSIS was touched?
- Not reporting is a decision too: write down why.

## Afterwards

1. Close the hole with a test that fails without the fix, and deploy.
2. Write down in private: timeline, cause, what worked, what was missing. Change this page.
3. Published details, if any, come after the fix is deployed.

## Verify

The old value is refused (try it once), the site and the alerts are quiet, the next backup and its drill are green, and the
answers to the questions above are written down.
