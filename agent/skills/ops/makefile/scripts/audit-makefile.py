#!/usr/bin/env python3
"""Audit a Makefile against the self-documenting help convention.

Usage: audit-makefile.py [MAKEFILE]

Prints PASS, FAIL and WARN lines with line numbers, then a summary.
Exit codes: 0 no FAIL, 1 at least one FAIL, 2 usage or read error.
"""

from __future__ import annotations

import re
import sys
from dataclasses import dataclass, field
from pathlib import Path

TARGET_LINE = re.compile(r"^(?P<names>[^\s:=#%][^:=#]*?)\s*::?(?!=)(?P<rest>.*)$")
HELP_LISTED_NAME = re.compile(r"^[a-zA-Z_-]+$")
DEFAULT_GOAL_HELP = re.compile(r"^\s*\.DEFAULT_GOAL\s*:?=\s*help\s*$")
SPECIAL_TARGET = re.compile(r"^\.[A-Z_]+$")


@dataclass
class Target:
    name: str
    line: int
    documented: bool
    has_recipe: bool = False


@dataclass
class Makefile:
    targets: dict[str, Target] = field(default_factory=dict)
    phony: set[str] = field(default_factory=set)
    default_goal_help: bool = False
    help_recipe: list[str] = field(default_factory=list)


def logical_lines(text: str) -> list[tuple[int, str]]:
    joined: list[tuple[int, str]] = []
    start, buffer = 0, ""
    for number, raw in enumerate(text.splitlines(), start=1):
        if not buffer:
            start = number
        if raw.endswith("\\"):
            buffer += raw[:-1] + " "
            continue
        joined.append((start, buffer + raw))
        buffer = ""
    if buffer:
        joined.append((start, buffer))
    return joined


def parse(text: str) -> Makefile:
    makefile = Makefile()
    current_recipe: list[str] | None = None
    current_targets: list[Target] = []
    for number, line in logical_lines(text):
        if line.startswith("\t"):
            for target in current_targets:
                target.has_recipe = True
            if current_recipe is not None:
                current_recipe.append(line)
            continue
        current_recipe = None
        current_targets = []
        if DEFAULT_GOAL_HELP.match(line):
            makefile.default_goal_help = True
            continue
        match = TARGET_LINE.match(line)
        if not match:
            continue
        names = match["names"].split()
        rest = match["rest"]
        if names == [".PHONY"]:
            makefile.phony.update(rest.split("##")[0].split())
            continue
        documented = "##" in rest
        rest_has_inline_recipe = ";" in rest.split("##")[0]
        for name in names:
            if SPECIAL_TARGET.match(name) or "$" in name:
                continue
            target = makefile.targets.get(name)
            if target is None:
                target = makefile.targets[name] = Target(name, number, documented)
            elif documented and not target.documented:
                target.line, target.documented = number, True
            target.has_recipe = target.has_recipe or rest_has_inline_recipe
            current_targets.append(target)
        if "help" in names:
            current_recipe = makefile.help_recipe
    return makefile


def audit(path: Path, makefile: Makefile) -> tuple[list[str], int]:
    lines: list[str] = []
    failures = 0

    def report(level: str, message: str) -> None:
        nonlocal failures
        failures += level == "FAIL"
        lines.append(f"{level}: {message}")

    if makefile.default_goal_help:
        report("PASS", ".DEFAULT_GOAL set to help")
    else:
        report("FAIL", ".DEFAULT_GOAL := help is missing")

    help_target = makefile.targets.get("help")
    recipe = "\n".join(makefile.help_recipe)
    if help_target is None:
        report("FAIL", "no help target")
    elif "awk" not in recipe or "##" not in recipe:
        report("FAIL", f"help target (line {help_target.line}) does not use the awk ## pattern")
    else:
        report("PASS", f"help target uses the awk ## pattern (line {help_target.line})")
        if "$(MAKEFILE_LIST)" not in recipe:
            report("WARN", "help does not read $(MAKEFILE_LIST): included Makefiles are not listed")

    undocumented = [t for t in makefile.targets.values() if not t.documented and t.has_recipe]
    if undocumented:
        names = ", ".join(f"{t.name} (line {t.line})" for t in undocumented)
        report("FAIL", f"{len(undocumented)} targets missing ## descriptions: {names}")
    else:
        report("PASS", "every target with a recipe has a ## description")

    aliases = [t for t in makefile.targets.values() if not t.documented and not t.has_recipe]
    if aliases:
        names = ", ".join(f"{t.name} (line {t.line})" for t in aliases)
        report("WARN", f"recipe-less targets without ## (hidden from help): {names}")

    hidden = [t for t in makefile.targets.values() if t.documented and not HELP_LISTED_NAME.match(t.name)]
    if hidden:
        names = ", ".join(f"{t.name} (line {t.line})" for t in hidden)
        report("WARN", f"help regex ^[a-zA-Z_-]+: does not list: {names}")

    directory = path.parent
    not_phony = [
        t
        for t in makefile.targets.values()
        if t.name not in makefile.phony
        and not (directory / t.name).exists()
        and "/" not in t.name
        and "." not in t.name
    ]
    if not_phony:
        names = ", ".join(f"{t.name} (line {t.line})" for t in not_phony)
        report("WARN", f"missing .PHONY for: {names}")

    return lines, failures


def main(argv: list[str]) -> int:
    usage = (__doc__ or "Usage: audit-makefile.py [MAKEFILE]").strip()
    if len(argv) == 2 and argv[1] in {"-h", "--help"}:
        print(usage)
        return 0
    if len(argv) > 2:
        print(usage, file=sys.stderr)
        return 2
    path = Path(argv[1] if len(argv) == 2 else "Makefile")
    try:
        text = path.read_text(encoding="utf-8")
    except OSError as error:
        print(f"audit-makefile.py: cannot read {path}: {error.strerror}", file=sys.stderr)
        return 2

    lines, failures = audit(path, parse(text))
    print(f"Makefile Audit: {path}\n")
    print("\n".join(lines))
    counts = {level: sum(line.startswith(level) for line in lines) for level in ("PASS", "FAIL", "WARN")}
    print(f"\nSummary: {counts['PASS']} passed, {counts['FAIL']} failed, {counts['WARN']} warnings")
    return 1 if failures else 0


if __name__ == "__main__":
    sys.exit(main(sys.argv))
