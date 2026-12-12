#!/usr/bin/env python3
"""Resolve one immutable source and complete image set for a manual release."""

from datetime import datetime, timezone
import json
import os
import re
import subprocess


SERVICES = ("api", "web", "scraper", "mcp") if os.environ.get("GITHUB_REPOSITORY", "").lower().endswith("/kreditozrouti") else ("api", "web", "scraper")
DIGEST = re.compile(r"sha256:[a-f0-9]{64}")
VERSION = re.compile(r"\d{4}\.\d{2}\.\d{2}-[1-9][0-9]*")


def calver(created_at, run_number):
    """Release version: UTC date of the building run plus its run number, e.g. 2026.10.25-142."""
    version = f"{created_at[:10].replace('-', '.')}-{run_number}"
    require(VERSION.fullmatch(version), "invalid release version")
    return version


def require(condition, message):
    if not condition:
        raise SystemExit(message)


def command(*args):
    return subprocess.check_output(args, text=True).strip()


def unique_object(pairs):
    result = {}
    for key, value in pairs:
        require(key not in result, "duplicate JSON key")
        result[key] = value
    return result


def resolve(ref):
    require(ref and not ref.startswith("-") and not any(ord(c) < 32 for c in ref), "invalid source ref")
    # The checkout contains all repository refs. Git resolves names locally, without shell interpolation.
    for candidate in (ref, "origin/" + ref):
        result = subprocess.run(["git", "rev-parse", "--verify", "--end-of-options", candidate + "^{commit}"], capture_output=True, text=True)
        if result.returncode == 0:
            return result.stdout.strip()
    subprocess.run(["git", "fetch", "--no-tags", "origin", ref], check=True, capture_output=True)
    return command("git", "rev-parse", "--verify", "FETCH_HEAD^{commit}")


def validate_images(images, services=SERVICES):
    require(isinstance(images, dict) and set(images) == set(services), "digests must contain every application service exactly once")
    require(all(isinstance(value, str) and DIGEST.fullmatch(value) for value in images.values()), "invalid image digest")
    return images


def main():
    env = os.environ
    repository = env["GITHUB_REPOSITORY"]
    require(repository.lower() in ("h7kz/kreditozrouti", "h7kz/ohlidame"), "unexpected repository")
    target = env.get("TARGET_ENVIRONMENT", "production")
    mode = env.get("RELEASE_MODE", "reuse")
    require(target == "production", "unsupported app environment")
    require(mode in ("build", "reuse", "existing"), "unsupported release mode")
    services = SERVICES
    selected_ref = env.get("SOURCE_REF", "")
    tag, encoded_images = env.get("IMAGE_TAG", ""), env.get("IMAGE_DIGESTS", "")
    require(not encoded_images or mode == "existing", "digests are existing-only")
    require(not tag or mode in ("reuse", "existing"), "image_tag is reuse/existing-only")
    require(not (tag and encoded_images), "choose image_tag or digests")
    require(env.get("NO_CACHE", "false") != "true" or mode in ("build", "reuse"), "no_cache requires build/reuse")
    source = resolve(selected_ref or env["GITHUB_SHA"])
    images = {}
    version = calver(datetime.now(timezone.utc).strftime("%Y-%m-%d"), env["GITHUB_RUN_NUMBER"])
    tag = tag or f"{target}-{source}"
    require(re.fullmatch(r"[A-Za-z0-9_][A-Za-z0-9_.-]{0,127}", tag), "invalid image_tag")
    if encoded_images:
        images = validate_images(json.loads(encoded_images, object_pairs_hook=unique_object), services)
    elif mode in ("reuse", "existing"):
        for service in services:
            reference = f"ghcr.io/{repository.lower()}/{service}:{tag}"
            result = subprocess.run(["docker", "buildx", "imagetools", "inspect", reference, "--format", "{{json .Manifest}}"], text=True, capture_output=True)
            if result.returncode == 0:
                value = json.loads(result.stdout).get("digest", "")
                require(isinstance(value, str) and DIGEST.fullmatch(value), f"invalid registry digest for {service}")
                images[service] = value
            elif mode == "existing":
                raise SystemExit(f"existing mode requires a published {service} image at {tag}")
    outputs = {"source_commit": source, "mode": mode, "image_tag": tag, "version": version}
    outputs.update({service.replace("-", "_") + "_digest": images.get(service, "") for service in services})
    with open(env["GITHUB_OUTPUT"], "a", encoding="utf-8") as output:
        for key, value in outputs.items():
            output.write(f"{key}={value}\n")
    if env.get("GITHUB_STEP_SUMMARY"):
        with open(env["GITHUB_STEP_SUMMARY"], "a", encoding="utf-8") as summary:
            summary.write(f"Version: `{version}`\n\nSource: `{source}`\n\nTarget: `{target}`; mode: `{mode}`; lookup tag: `{tag}`\n\n")
            summary.write("| Service | Selected digest |\n| --- | --- |\n")
            for service in services:
                summary.write(f"| {service} | {images.get(service, 'build from selected source')} |\n")
    print(f"Resolved source={source} target={target} mode={mode} existing_images={','.join(images)}")


if __name__ == "__main__":
    main()
