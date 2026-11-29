#!/usr/bin/env python3
"""List the commits of a release range as a draft for release notes.

Usage: list-commits.py [RANGE]

RANGE defaults to <last tag>..HEAD, or the full history when no tag exists.
Groups non-merge commits by Conventional Commits type, marks breaking
markers (! or BREAKING CHANGE) and commits whose subject needs a closer
read, and prints a provisional SemVer bump. Prefixes can lie: treat the
output as a reading list, not as the release notes.

Exit codes: 0 success, 1 empty range, 2 usage or git error.
"""

from __future__ import annotations

import re
import subprocess
import sys
from dataclasses import dataclass

HEADER = re.compile(r"^(?P<type>[a-z]+)(?:\((?P<scope>[^)]*)\))?(?P<bang>!)?:\s*(?P<summary>.+)$")
REFERENCE = re.compile(r"(?:\(#(\d+)\)|#(\d+)\b)")
VAGUE = re.compile(r"^(wip|fix(es)?|update[sd]?|changes?|misc|stuff|cleanup|tweaks?|minor)\b", re.IGNORECASE)
NOISE_TYPES = {"style", "test", "ci", "chore", "build"}
SECTION_ORDER = ["feat", "fix", "perf", "refactor", "revert", "docs", "build", "ci", "test", "style", "chore", "other"]


@dataclass
class Commit:
    sha: str
    subject: str
    body: str
    kind: str
    scope: str
    breaking: bool
    needs_read: bool
    references: list[str]


def git(*args: str) -> str:
    result = subprocess.run(["git", *args], capture_output=True, text=True, check=False)
    if result.returncode != 0:
        raise RuntimeError(result.stderr.strip() or f"git {' '.join(args)} failed")
    return result.stdout


def default_range() -> str:
    try:
        tag = git("describe", "--tags", "--abbrev=0").strip()
    except RuntimeError:
        return "HEAD"
    return f"{tag}..HEAD"


def check_range(revision_range: str) -> None:
    for end in revision_range.split(".."):
        if end:
            git("rev-parse", "--verify", "--quiet", f"{end}^{{commit}}")


def parse(raw: str) -> list[Commit]:
    commits: list[Commit] = []
    for record in raw.split("\x00"):
        record = record.strip("\n")
        if not record:
            continue
        sha, _, rest = record.partition("\x1f")
        subject, _, body = rest.partition("\x1f")
        match = HEADER.match(subject)
        kind = match["type"] if match else "other"
        breaking = bool(match and match["bang"]) or "BREAKING CHANGE" in body or "BREAKING-CHANGE" in body
        summary = match["summary"] if match else subject
        needs_read = breaking or not match or bool(VAGUE.match(summary)) or len(summary.split()) < 3
        references = [a or b for a, b in REFERENCE.findall(subject + "\n" + body)]
        commits.append(
            Commit(
                sha=sha,
                subject=subject,
                body=body.strip(),
                kind=kind if kind in SECTION_ORDER else "other",
                scope=(match["scope"] or "") if match else "",
                breaking=breaking,
                needs_read=needs_read,
                references=sorted(set(references)),
            )
        )
    return commits


def provisional_bump(commits: list[Commit]) -> tuple[str, str]:
    breaking = [c for c in commits if c.breaking]
    if breaking:
        return "major", f"breaking marker in {breaking[0].sha} {breaking[0].subject}"
    features = [c for c in commits if c.kind == "feat"]
    if features:
        return "minor", f"feat in {features[0].sha} {features[0].subject}"
    return "patch", "no breaking marker and no feat commit"


def render(revision_range: str, commits: list[Commit]) -> str:
    lines = [f"Range: {revision_range} ({len(commits)} non-merge commits)", ""]
    for kind in SECTION_ORDER:
        group = [c for c in commits if c.kind == kind]
        if not group:
            continue
        label = f"{kind} (usually noise)" if kind in NOISE_TYPES else kind
        lines.append(f"## {label}")
        for commit in group:
            flags = []
            if commit.breaking:
                flags.append("BREAKING")
            if commit.needs_read:
                flags.append("READ")
            if commit.references:
                flags.append(" ".join(f"#{r}" for r in commit.references))
            suffix = f"  [{', '.join(flags)}]" if flags else ""
            lines.append(f"- {commit.sha} {commit.subject}{suffix}")
        lines.append("")
    bump, reason = provisional_bump(commits)
    lines.append(f"Provisional bump: {bump} ({reason})")
    lines.append("READ marks commits whose body or diff you must read before you classify them.")
    return "\n".join(lines)


def main(argv: list[str]) -> int:
    usage = (__doc__ or "Usage: list-commits.py [RANGE]").strip()
    if len(argv) == 2 and argv[1] in {"-h", "--help"}:
        print(usage)
        return 0
    if len(argv) > 2:
        print(usage, file=sys.stderr)
        return 2
    try:
        revision_range = argv[1] if len(argv) == 2 else default_range()
        check_range(revision_range)
        raw = git("log", revision_range, "--no-merges", "--format=%h%x1f%s%x1f%b%x00")
    except RuntimeError as error:
        print(f"list-commits.py: {error}", file=sys.stderr)
        return 2
    commits = parse(raw)
    if not commits:
        print(f"list-commits.py: no non-merge commits in {revision_range}", file=sys.stderr)
        return 1
    print(render(revision_range, commits))
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv))
