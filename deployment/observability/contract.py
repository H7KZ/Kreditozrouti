#!/usr/bin/env python3
"""Checks what promtool cannot see in this observability bundle (docs/architecture/MONITORING.md).

- Every rule selects project="kreditozrouti".
- Every alert links a runbook section that exists in this repository.
- Every Prometheus alert has a unit test in which it fires and one in which it stays silent. The Loki ruler has no
  unit tests, so its alerts are exempt.
- Every dashboard uses only datasources the shared stack provisions.
- The workflow that installs the bundle packs scrape.yml, which the edge rules depend on.

Usage: contract.py <repository root>. Exit 0 valid, 1 with one line per problem.
"""

import json
import re
import sys
from pathlib import Path

import yaml

RUNBOOK_BASE = "https://github.com/H7KZ/Kreditozrouti/blob/main/"
DATASOURCES = {"prometheus", "loki-kreditozrouti", "umami", "-- Grafana --"}


def read_yaml(path):
    return yaml.safe_load(path.read_text(encoding="utf-8"))


def rules_in(paths):
    for path in paths:
        for group in read_yaml(path)["groups"]:
            for rule in group["rules"]:
                yield path.name, rule


def anchors(markdown):
    """The heading anchors GitHub generates for a Markdown file."""
    headings = re.findall(r"^#{1,6} +(.+?) *$", markdown, re.M)
    return {re.sub(r"[^\w\- ]", "", heading.lower()).replace(" ", "-") for heading in headings}


def runbook_problem(root, rule):
    url = (rule.get("annotations") or {}).get("runbook_url", "")
    if not url.startswith(RUNBOOK_BASE):
        return f"needs a runbook_url below {RUNBOOK_BASE}"
    relative, _, anchor = url.removeprefix(RUNBOOK_BASE).partition("#")
    page = root / relative
    if not page.is_file():
        return f"links a runbook that does not exist: {relative}"
    if anchor and anchor not in anchors(page.read_text(encoding="utf-8")):
        return f"links a section that does not exist: {relative}#{anchor}"
    return None


def untested(alerts, tests):
    """Alerts without a firing test, and alert names with fewer silent tests than rules of that name."""
    fired, silent = [], {}
    for test in tests:
        for check in test.get("alert_rule_test", []):
            name = check["alertname"]
            expected = check.get("exp_alerts") or []
            if not expected:
                silent[name] = silent.get(name, 0) + 1
            fired += [(name, alert.get("exp_labels", {})) for alert in expected]
    names = [rule["alert"] for rule in alerts]
    for rule in alerts:
        labels = (rule.get("labels") or {}).items()
        if not any(name == rule["alert"] and labels <= seen.items() for name, seen in fired):
            yield f"{rule['alert']} {dict(labels)}: no test in which it fires"
    for name in sorted(set(names)):
        if silent.get(name, 0) < names.count(name):
            yield f"{name}: {silent.get(name, 0)} tests in which it stays silent for {names.count(name)} rules"


def datasources(node):
    if isinstance(node, dict):
        source = node.get("datasource")
        if isinstance(source, dict) and "uid" in source:
            yield source["uid"]
        for value in node.values():
            yield from datasources(value)
    elif isinstance(node, list):
        for value in node:
            yield from datasources(value)


def problems(root):
    bundle = root / "deployment" / "observability"
    prometheus = list(rules_in(sorted(bundle.glob("prometheus/rules/*.yml"))))
    loki = list(rules_in(sorted(bundle.glob("loki/rules/*.yml"))))

    for file, rule in prometheus + loki:
        name = rule.get("alert") or rule.get("record")
        if 'project="kreditozrouti"' not in rule["expr"]:
            yield f'{file}: {name} does not select project="kreditozrouti"'
        if "alert" in rule and (problem := runbook_problem(root, rule)):
            yield f"{file}: {name} {problem}"

    tests = [test for path in sorted(bundle.glob("prometheus/tests/*.yml")) for test in read_yaml(path)["tests"]]
    yield from untested([rule for _, rule in prometheus if "alert" in rule], tests)

    for path in sorted(bundle.glob("grafana/dashboards/*.json")):
        for uid in sorted(set(datasources(json.loads(path.read_text(encoding="utf-8"))))):
            if uid not in DATASOURCES and not re.fullmatch(r"\$\{?\w+\}?", uid):
                yield f"{path.name}: datasource uid {uid!r} is not one the shared stack provisions"

    workflow = (root / ".github" / "workflows" / "deploy-observability.yml").read_text(encoding="utf-8")
    if not re.search(r"^ *tar .*\bscrape\.yml\b", workflow, re.M):
        yield "deploy-observability.yml does not pack scrape.yml"


if __name__ == "__main__":
    found = list(problems(Path(sys.argv[1])))
    print("\n".join(found))
    sys.exit(1 if found else 0)
