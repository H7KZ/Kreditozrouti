"""Checks what the workflows of this public repository promise about where they run and what they may use.

- Pull requests never get the self-hosted runner. The runner picker itself is executed for every kind of event, with an
  idle runner on offer, and only events that need write access to this repository may take it.
- The self-hosted label is written in the picker only, and no workflow runs on `pull_request_target`.
- Every action is pinned to a commit with its version, every job has a time limit, every workflow states its
  permissions, and no checkout leaves the token in the git configuration.

A pull request can change these files for its own run, so this guards against our mistakes; the repository settings are
the guard against others (docs/runbooks/deploy-and-release.md).

Usage: python3 .github/workflow-policy.py
"""

import os
import pathlib
import re
import shutil
import subprocess
import sys
import tempfile

import yaml

WORKFLOWS = pathlib.Path(__file__).resolve().parent / "workflows"
PICKER = "_runner.yml"
TRUSTED_EVENTS = {"push", "workflow_dispatch", "schedule"}
OTHER_EVENTS = {"pull_request", "pull_request_target", "pull_request_review", "issue_comment", "workflow_run", "merge_group", ""}
PINNED = re.compile(r"uses:\s+[\w.-]+/[\w./-]+@[0-9a-f]{40} # v\d+(\.\d+)*$")


def picked_labels(script: str, event: str) -> str:
    """Runs the picker's own script with a `gh` that always reports one idle runner."""
    # By its full path: Windows would start the bash of WSL.
    with tempfile.TemporaryDirectory() as folder:
        stub = pathlib.Path(folder) / "gh"
        stub.write_text("#!/bin/sh\necho 1\n", newline="\n")
        stub.chmod(0o755)
        output = pathlib.Path(folder) / "output"
        env = os.environ | {
            "PATH": folder + os.pathsep + os.environ["PATH"],
            "GH_TOKEN": "present",
            "GITHUB_REPOSITORY": "owner/repository",
            "GITHUB_OUTPUT": output.as_posix(),
            "HOSTED_ONLY": "false",
            "EVENT": event,
        }
        subprocess.run([shutil.which("bash"), "-e", "-c", script], env=env, check=True, capture_output=True)
        return output.read_text()


def problems():
    files = {path.name: path.read_text(encoding="utf-8") for path in sorted(WORKFLOWS.glob("*.yml"))}
    parsed = {name: yaml.safe_load(text) for name, text in files.items()}

    pick = parsed[PICKER]["jobs"]["pick"]["steps"][0]["run"]
    for event in sorted(TRUSTED_EVENTS | OTHER_EVENTS):
        if ("self-hosted" in picked_labels(pick, event)) != (event in TRUSTED_EVENTS):
            yield f"{PICKER}: wrong runner for the event '{event}'"

    for name, text in files.items():
        workflow = parsed[name]
        code = "\n".join(line.split(" #")[0] for line in text.splitlines() if not line.lstrip().startswith("#"))
        if name != PICKER and re.search(r"self-hosted|hetzner", code):
            yield f"{name}: names the self-hosted runner itself; use {PICKER}"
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
            if "timeout-minutes" not in job:
                yield f"{name}: job {job_id} has no time limit"
            for step in job["steps"]:
                if step.get("uses", "").startswith("actions/checkout@") and step.get("with", {}).get("persist-credentials") is not False:
                    yield f"{name}: a checkout in job {job_id} keeps the token (persist-credentials: false)"


if __name__ == "__main__":
    found = list(problems())
    print("\n".join(found) or "workflow policy: ok")
    sys.exit(1 if found else 0)
