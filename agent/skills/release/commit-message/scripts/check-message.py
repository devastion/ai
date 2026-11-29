#!/usr/bin/env python3
"""Check a commit message against the commit-message skill rules.

Reads the message from FILE, from stdin with -, or from commit REV (default:
HEAD). Git comment lines (#) and the scissors section are ignored.

Style auto matches the git extension's /commit: conventional when more than
half of the last 30 subjects use Conventional Commits, otherwise imperative.

Exit codes: 0 all rules pass (warnings allowed), 1 a rule fails, 2 usage or
read error.
"""

from __future__ import annotations

import argparse
import re
import subprocess
import sys
from pathlib import Path

TYPES = ("feat", "fix", "docs", "style", "refactor", "perf", "test", "build", "ci", "chore", "revert")
CONVENTIONAL = re.compile(r"^(?P<type>[a-z]+)(?:\((?P<scope>[^()\s]+)\))?(?P<bang>!)?: (?P<summary>\S.*)$")
TYPE_PREFIX = re.compile(r"^[A-Za-z]+(?:\([^)]*\))?!?: ")
URL_ONLY = re.compile(r"^\s*(\[\d+\]:\s*)?<?https?://\S+>?\s*$")
BREAKING_FOOTER = re.compile(r"^BREAKING[ -]CHANGE: \S", re.MULTILINE)
SUBJECT_TARGET = 50
SUBJECT_MAX = 72
BODY_WIDTH = 72
HISTORY_SIZE = 30


def git(*args: str) -> subprocess.CompletedProcess[str]:
    return subprocess.run(["git", *args], capture_output=True, text=True, check=False)


def read_message(source: str) -> str:
    if source == "-":
        return sys.stdin.read()
    path = Path(source)
    if path.is_file():
        return path.read_text(encoding="utf-8")
    result = git("log", "-1", "--format=%B", source)
    if result.returncode != 0:
        raise OSError(result.stderr.strip() or f"cannot read commit {source}")
    return result.stdout


def detect_style(source: str) -> str:
    start = source if source not in {"-"} and not Path(source).is_file() else "HEAD"
    skip = ["--skip=1"] if start == source else []
    result = git("log", f"-{HISTORY_SIZE}", "--no-merges", "--format=%s", *skip, start)
    subjects = [line for line in result.stdout.splitlines() if line] if result.returncode == 0 else []
    if not subjects:
        return "imperative"
    matching = sum(1 for subject in subjects if CONVENTIONAL.match(subject))
    return "conventional" if matching > len(subjects) / 2 else "imperative"


def clean(message: str) -> list[str]:
    lines: list[str] = []
    for line in message.splitlines():
        if line.startswith("# ------------------------ >8"):
            break
        if not line.startswith("#"):
            lines.append(line.rstrip())
    while lines and not lines[-1]:
        lines.pop()
    while lines and not lines[0]:
        lines.pop(0)
    return lines


def check_conventional(subject: str, text: str) -> list[str]:
    match = CONVENTIONAL.match(subject)
    if not match:
        return [f"subject is not 'type(scope): summary' or 'type: summary': {subject!r}"]
    problems: list[str] = []
    if match["type"] not in TYPES:
        problems.append(f"type {match['type']!r} is not one of: {', '.join(TYPES)}")
    has_footer = BREAKING_FOOTER.search(text) is not None
    if match["bang"] and not has_footer:
        problems.append("'!' in the subject needs a 'BREAKING CHANGE:' footer")
    if has_footer and not match["bang"]:
        problems.append("'BREAKING CHANGE:' footer needs '!' after the type or scope")
    return problems


def check_imperative(subject: str) -> list[str]:
    problems: list[str] = []
    if TYPE_PREFIX.match(subject):
        problems.append(f"imperative style takes no type prefix: {subject!r}")
    elif not subject[:1].isupper():
        problems.append(f"subject must start with a capital letter: {subject!r}")
    return problems


def check(lines: list[str], style: str) -> tuple[list[str], list[str]]:
    if not lines:
        return ["message is empty"], []
    subject = lines[0]
    text = "\n".join(lines)
    failures = check_conventional(subject, text) if style == "conventional" else check_imperative(subject)
    warnings: list[str] = []
    if len(subject) > SUBJECT_MAX:
        failures.append(f"subject has {len(subject)} characters, limit {SUBJECT_MAX}")
    elif len(subject) > SUBJECT_TARGET:
        warnings.append(f"subject has {len(subject)} characters, aim for {SUBJECT_TARGET}")
    if subject.endswith("."):
        failures.append("subject ends with a period")

    body = lines[1:]
    if body and body[0]:
        failures.append("line 2 must be blank")
    for number, line in enumerate(body, start=2):
        if len(line) > BODY_WIDTH and not URL_ONLY.match(line):
            failures.append(f"line {number} has {len(line)} characters, limit {BODY_WIDTH}")
    return failures, warnings


def main() -> int:
    parser = argparse.ArgumentParser(
        prog="check-message.py",
        description=__doc__,
        formatter_class=argparse.RawDescriptionHelpFormatter,
    )
    parser.add_argument("source", nargs="?", default="HEAD", metavar="FILE | - | REV")
    parser.add_argument("--style", choices=("auto", "conventional", "imperative"), default="auto")
    args = parser.parse_args()

    try:
        lines = clean(read_message(args.source))
    except (OSError, UnicodeDecodeError) as error:
        print(f"check-message.py: {error}", file=sys.stderr)
        return 2
    style = detect_style(args.source) if args.style == "auto" else args.style
    failures, warnings = check(lines, style)
    for failure in failures:
        print(f"FAIL: {failure}")
    for warning in warnings:
        print(f"WARN: {warning}")
    if not failures:
        print(f"PASS ({style}): {lines[0]}")
    return 1 if failures else 0


if __name__ == "__main__":
    sys.exit(main())
