---
status: accepted
date: 2026-12-26
---

# Pull requests run on GitHub-hosted runners only

The repository is public and has a self-hosted runner. A pull request, also one of Dependabot, holds code that nobody has read
yet, so it runs on a machine that is thrown away afterwards.

- **The runner picker allows events, it does not exclude them.** Only `push`, `workflow_dispatch` and `schedule` may get the
  self-hosted runner. A new kind of event is GitHub-hosted until somebody decides otherwise.
- **A check runs the picker** for every kind of event (`.github/workflow-policy.py`), so the rule cannot be lost in an edit.

## Alternatives

- **Exclude forks only:** a list of exceptions has to be complete, a list of what is allowed does not.
- **No self-hosted runner at all:** the safest. Public repositories do not pay for GitHub-hosted minutes, so it would only cost
  speed. It stays the owner's decision; removing the runner needs no change here, the picker falls back by itself.
- **A second, isolated runner for pull requests:** one more server to look after, for no gain over GitHub-hosted.

## Consequences

- Runs of outside contributors need an approval on GitHub, and whoever approves reads the changes under `.github/` first.
- A run that somebody with write access dispatches on an unmerged ref is trusted. Merge or read it first.
