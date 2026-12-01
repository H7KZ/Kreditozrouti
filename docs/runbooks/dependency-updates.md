# Dependency updates

Use this to understand, review and operate Dependabot in this repository: what it opens, how to
review each kind of PR, and what to do with a major version. Configuration:
[`.github/dependabot.yml`](../../.github/dependabot.yml).

## What it is and when it starts

Dependabot opens version-update PRs on the 1st of each month at 06:00 Europe/Prague and security-update PRs
whenever an advisory matches. GitHub reads `.github/dependabot.yml` from the **default branch
(`main`) only**: an edit on any other branch has no effect until it is merged to `main`.

## How it is configured

**One PR per month** (1st, 06:00 Europe/Prague) holds every update of every ecosystem, majors included (multi-ecosystem group `all-dependencies`, commit prefix `build(deps)`). You edit it by hand and merge it; nothing is auto-merged.
`cooldown`: a release must be 7 days old (npm majors 14). It is supply-chain protection against a bad or hijacked release; it does not delay security updates.

| Ecosystem            | Directories                                                    | Ignored                                  |
| -------------------- | -------------------------------------------------------------- | ---------------------------------------- |
| github-actions       | `/`                                                            | none                                     |
| npm (pnpm workspace) | `/` (covers `apps/`, `packages/`)                              | `@types/node`, `typescript`: major       |
| docker (Dockerfiles) | `/apps/*`                                                      | `node`: major                            |
| docker-compose       | `/`, `/deployment/{development,ingress,monitoring,production}` | mysql, redis, postgres: **all versions** |

### Target branch

All version-update entries use `target-branch: develop`. `develop` is where this repository integrates
and releases from (PR `develop` to `main`); it is far ahead of `main`, so a bump opened against `main` would read stale
manifests and lockfile. `verify.yml` (Verify Code) runs on pull requests to `main` **and** `develop`, so Dependabot PRs
are checked before merge and then reach `main` through the normal release PR. Security-update PRs always target the
default branch (`main`); merge or cherry-pick them to `develop` as well so the two do not diverge.

### Why these are ignored

An `ignore` entry blocks only the listed update type; minor and patch updates of the same dependency still arrive. Each has a comment in the YAML.

- **mysql, redis, postgres, every version**: these images are pinned by digest and the deploy data-image guard refuses to replace a running MySQL or Redis container whose resolved image differs, so even a patch tag bump breaks the deploy; a major also changes the on-disk format. Changes are a reviewed manual edit with a fresh backup. See [A major update](#a-major-update) and [Troubleshooting](troubleshooting.md#a-deploy-fails-on-a-data-image-mismatch).
- **node major**: Node moves by hand to the next LTS (even) major, together with `engines`, the Dockerfiles, `@types/node` and the CI Node version.
- **@types/node major**: tracks the Node major above; bumped in the same change.
- **Check before keeping**: Traefik, CrowdSec, the socket proxy, Umami (migrates its database on start).
- **Skipped by nature**: images tagged by `${VAR}` (the app images built from this repository, pinned by digest at deploy time) cannot be resolved by Dependabot.

## Reviewing a PR

1. Read the PR body: version range, release notes, the cooldown age. Take the repository's own rules into account (`AGENTS.md`).
2. Check CI. `Verify Code` runs formatting, lint, type-check, tests, the build, ShellCheck, the monitoring validation and the toolkit pin check.
   It does **not** build the Docker images, start the Compose stack or exercise a database against a new engine version.
3. A merged bump changes nothing on a server until a deploy runs it: merging to `main` triggers the workflows described in
   [Deploy and release](deploy-and-release.md); infrastructure images in `deployment/ingress` and `deployment/monitoring` move only through
   **Deploy Ingress** and **Deploy Monitoring**, run by hand.
4. For an image PR read the upstream release notes for a changed default, a removed environment variable or a migration. For a patch or
   minor bump of a database engine, check that a recent backup exists ([Backups](backups.md)).
5. Edit the PR branch as needed (revert or adjust any bump), then merge once green. Never put `[dependabot skip]` in your commit
   messages (it lets Dependabot overwrite them); `@dependabot recreate` also discards them. Merge soon: Dependabot may not add
   newer releases to an open grouped PR.

## A major update

Majors arrive inside the same PR.

1. Read the upstream migration guide. Decide whether it is worth doing now; if not, revert that bump in the PR (add an `ignore` entry to stop it returning).
2. If keeping it, make the changes the guide requires on the PR branch; do not merge a bare version bump of anything stateful.
3. **postgres, mysql, mariadb, redis changes are migrations, not bumps.** They are ignored on purpose, so there is no PR: plan the change (take a fresh
   backup and prove a restore with [Backups](backups.md), dump and restore or the engine's upgrade tool on a scratch copy, a rollback path,
   a maintenance window), then edit the image tag by hand in a normal PR.
4. Node: change `engines`, every Dockerfile, the CI Node version and `@types/node` in one PR.

## The toolkit pin is not Dependabot's

`deployment/toolkit`, `deployment/toolkit.lock` and `deployment/vendor/**` are managed files.
No Dependabot entry covers them, and nothing may edit them by hand. A new toolkit release reaches
this repository only through the Toolkit repository:

```bash
# local, in a Toolkit checkout next to this repository
npm run repin
```

Review and commit the result here. See [Toolkit releasing](https://github.com/H7KZ/Toolkit/tree/main/docs/releasing.md).

## GitHub settings that must be on

Repository **Settings > Advanced Security** (or **Code security**), set by the owner on GitHub
(not in Git):

| Setting                     | State                                         |
| --------------------------- | --------------------------------------------- |
| Dependency graph            | enabled                                       |
| Dependabot alerts           | enabled                                       |
| Dependabot security updates | enabled                                       |
| Dependabot version updates  | enabled (this is what reads `dependabot.yml`) |

Labels: Dependabot only applies labels that exist. `dependencies`, `github_actions`, `javascript`
and `docker` are Dependabot's own defaults and are created for you; a label you rename or delete is
silently skipped.

## Trigger and inspect

- **Run now**: GitHub, **Insights > Dependency graph > Dependabot**, pick the ecosystem, **Check for updates**.
  The same page shows the last run, its log and any error (an unreachable directory, an unparseable file).
- **Re-run after a config change**: merge to `main`; Dependabot re-evaluates on its own within minutes.
- **One PR, ad hoc commands** (comment on the PR): `@dependabot rebase`, `@dependabot recreate`,
  `@dependabot ignore this major version`, `@dependabot ignore this dependency`. Prefer a durable
  `ignore` entry in `dependabot.yml` (with a comment) over a PR comment: it survives and is reviewed.
- **Security alerts**: **Security > Dependabot**. Security PRs ignore the cooldown, the schedule and
  `target-branch`; they open against `main`.

## Verify

- **Insights > Dependency graph > Dependabot** lists every ecosystem in `dependabot.yml` with a recent successful run and no error.
- The 1st of the month brings one `build(deps)` PR for the `all-dependencies` group.
- `python3 ../Toolkit/scripts/check-consumers.py <this repository>` (local, Toolkit checkout beside this one) reports no `dependabot` finding.
