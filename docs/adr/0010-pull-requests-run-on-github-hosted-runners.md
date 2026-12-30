---
status: accepted, amended 2026-12-30 (one fixed runner for all jobs, not only for pull requests)
date: 2026-12-26
---

# All jobs run on one fixed GitHub-hosted runner

The repository is public, so standard GitHub-hosted runners cost nothing. Every job, of a pull request, a deploy or a
schedule, runs on `ubuntu-26.04`: a fresh machine that is thrown away afterwards.

- **Each job names the runner itself.** No workflow chooses one while it runs, and none needs a token to ask.
- **The label is a version, not `ubuntu-latest`,** so a new image arrives with a change of ours and not by itself.
- **A check reads every job** (`.github/workflow-policy.py`), so the rule cannot be lost in an edit.

Until 2026-12-30 only pull requests had this rule. Other events could get a runner of our own when it was idle, which was
faster, but a job then met one of two different machines.

## Alternatives

- **Our own runner when it is idle:** two environments to keep equal, one more server to look after, for some speed.
- **A larger GitHub-hosted runner:** it is paid, also for a public repository.

## Consequences

- Deploy Observability installs on the server when its own file changes on `main`. It therefore still asks `_runner.yml`,
  which answers with the same label, until that file changes for another reason.
- Runs of outside contributors need an approval on GitHub, and whoever approves reads the changes under `.github/` first.
- A run that somebody with write access dispatches on an unmerged ref is trusted. Merge or read it first.
