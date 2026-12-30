"""Checks what the workflows of this public repository promise about where they run and what they may use.

- Every job runs on one fixed runner, named in the job itself. Deploy Observability asks `_runner.yml` for it, and that
  file may answer with nothing else.
- No workflow runs on `pull_request_target`.
- Every action is pinned to a commit with its version, every job has a time limit, every workflow states its
  permissions, and no checkout leaves the token in the git configuration.

A pull request can change these files for its own run, so this guards against our mistakes; the repository settings are
the guard against others (docs/runbooks/deploy-and-release.md).

Usage: python3 .github/workflow-policy.py
"""

import pathlib
import re
import sys

import yaml

WORKFLOWS = pathlib.Path(__file__).resolve().parent / "workflows"
RUNNER = "ubuntu-26.04"
ANSWER = "_runner.yml"
ANSWER_SCRIPT = f"""echo 'labels=["{RUNNER}"]' >> "$GITHUB_OUTPUT\""""
ASKS = "deploy-observability.yml"
ASKED = "${{ fromJSON(needs.runner.outputs.labels) }}"
PINNED = re.compile(r"uses:\s+[\w.-]+/[\w./-]+@[0-9a-f]{40} # v\d+(\.\d+)*$")


def problems():
    files = {path.name: path.read_text(encoding="utf-8") for path in sorted(WORKFLOWS.glob("*.yml"))}
    parsed = {name: yaml.safe_load(text) for name, text in files.items()}

    if [step.get("run", "").strip() for step in parsed[ANSWER]["jobs"]["pick"]["steps"]] != [ANSWER_SCRIPT]:
        yield f"{ANSWER}: must answer {RUNNER} and nothing else"

    for name, text in files.items():
        workflow = parsed[name]
        # YAML 1.1 reads the key `on` as true.
        if "pull_request_target" in str(workflow.get("on", workflow.get(True))):
            yield f"{name}: runs on pull_request_target"
        if "permissions" not in workflow:
            yield f"{name}: states no permissions"
        for line in text.splitlines():
            if re.match(r"\s*(- )?uses:", line) and "uses: ./" not in line and not PINNED.search(line.rstrip()):
                yield f"{name}: not pinned to a commit with its version: {line.strip()}"
        for job_id, job in workflow["jobs"].items():
            if "steps" not in job:
                continue
            if job.get("runs-on") != (ASKED if name == ASKS else RUNNER):
                yield f"{name}: job {job_id} does not run on {RUNNER}"
            if "timeout-minutes" not in job:
                yield f"{name}: job {job_id} has no time limit"
            for step in job["steps"]:
                if step.get("uses", "").startswith("actions/checkout@") and step.get("with", {}).get("persist-credentials") is not False:
                    yield f"{name}: a checkout in job {job_id} keeps the token (persist-credentials: false)"


if __name__ == "__main__":
    found = list(problems())
    print("\n".join(found) or "workflow policy: ok")
    sys.exit(1 if found else 0)
