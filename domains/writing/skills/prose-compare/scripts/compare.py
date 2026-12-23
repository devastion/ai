"""Inventory protected Markdown content, or compare it between two versions.

Usage:
  python3 compare.py <file>                 inventory and structural warnings
  python3 compare.py <original> <revision>  protected values removed or added

Exit status: 0 nothing to report, 1 warnings or differences, 2 usage or
read error. Heuristics only: meaning, order and rendered anchors still need
a reader.
"""

import collections
import re
import sys

# Kind (such as "Link") to protected value to the lines it appears on.
Inventory = dict[str, dict[str, list[int]]]

LIMIT = 200
MAX_BYTES = 1024 * 1024

FENCE = re.compile(r"^ {0,3}(`{3,}|~{3,})")
HEADING = re.compile(r"^ {0,3}#{1,6}\s+(.+?)\s*#*\s*$")
ANCHOR = re.compile(r"\b(?:id|name)=[\"']([^\"']+)[\"']", re.I)
INLINE_CODE = re.compile(r"(?<!`)(`+)([^`\n]+)\1(?!`)")
LINK = re.compile(r"!?\[[^\]\n]*\]\(\s*<?([^)\s>]+)")
DEFINITION = re.compile(r"^ {0,3}\[[^\]\n]+\]:\s*\S+.*$")
COMMAND = re.compile(r"^\s*\$ \S")
TOKEN = re.compile(
    r"(?<![\w-])(?:--[a-z][\w-]*(?:=\S+)?|-[a-z]\b|[+-]?v?\d+(?:[.,]\d+)*"
    r"(?:[ \t]?(?:%|[KMGT]i?B|bytes?|ms|ns|s|min|hours?|days?|Hz|px|USD|EUR)"
    r"(?!\w))?)",
    re.I,
)


def slug(heading: str) -> str:
    """Returns the anchor a renderer would likely generate for a heading."""
    text = re.sub(r"[^\w -]", "", heading.strip().lower())
    return text.replace(" ", "-")


def inventory(text: str) -> tuple[Inventory, list[str]]:
    """Lists the protected values in Markdown and its structural warnings.

    Args:
      text: The Markdown document.

    Returns:
      The protected values by kind, and warnings such as unclosed fences or
      local links that match no anchor.
    """
    values: Inventory = collections.defaultdict(
        lambda: collections.defaultdict(list)
    )
    issues: list[str] = []
    anchors: set[str] = set()
    local_links: list[tuple[str, int]] = []
    lines = text.splitlines()

    def add(kind: str, value: str, line: int) -> None:
        values[kind][value].append(line)

    i = 0
    while i < len(lines):
        line = lines[i]
        start = i + 1
        fence = FENCE.match(line)
        front = i == 0 and line == "---"
        if front or fence:
            marker = fence.group(1) if fence else None
            i += 1
            while i < len(lines):
                closing = lines[i]
                if front and re.match(r"^(---|\.\.\.)\s*$", closing):
                    break
                if (
                    marker
                    and re.match(r"^ {0,3}(`+|~+)\s*$", closing)
                    and (closing.strip().startswith(marker))
                ):
                    break
                i += 1
            kind = "Frontmatter" if front else "Code block"
            if i == len(lines):
                issues.append(f"Line {start} · unclosed {kind.lower()}")
            add(kind, "\n".join(lines[start - 1 : i + 1]), start)
            i += 1
            continue

        heading = HEADING.match(line)
        if heading:
            anchor = slug(heading.group(1))
            if anchor in anchors:
                issues.append(
                    f"Line {start} · repeated heading slug, "
                    "check generated anchors"
                )
            anchors.add(anchor)
            add("Heading slug", anchor, start)
        for match in ANCHOR.finditer(line):
            anchors.add(match.group(1))
            add("Explicit anchor", match.group(1), start)

        def code(match: re.Match[str], line: int = start) -> str:
            add("Inline code", match.group(2), line)
            return " "

        line = INLINE_CODE.sub(code, line)
        if DEFINITION.match(line):
            add("Link definition", line.strip(), start)
        for match in LINK.finditer(line):
            href = match.group(1)
            add("Link", href, start)
            if href.startswith("#"):
                local_links.append((href[1:], start))
        if COMMAND.match(line):
            add("Command", line.strip(), start)
        for match in TOKEN.finditer(LINK.sub(" ", line)):
            token = match.group(0)
            flag = re.match(r"^--?[a-z]", token, re.I)
            add("Flag" if flag else "Number or unit", token, start)
        i += 1

    for anchor, line in local_links:
        if anchor and anchor not in anchors:
            issues.append(
                f"Line {line} · local link #{anchor} matches no anchor"
            )
    return values, issues


def check(text: str) -> tuple[list[str], bool]:
    """Inventories one document.

    Args:
      text: The Markdown document.

    Returns:
      The report rows, and whether there are structural warnings.
    """
    values, issues = inventory(text)
    rows = list(issues)
    for kind, group in values.items():
        rows.append(f"{kind} · {sum(len(lines) for lines in group.values())}")
    if not issues:
        rows.insert(0, "No structural warnings detected.")
    return rows, bool(issues)


def compare(before: str, after: str) -> tuple[list[str], bool]:
    """Compares the protected values of two versions of a document.

    Args:
      before: The original Markdown.
      after: The revised Markdown.

    Returns:
      The report rows, and whether any protected value or warning changed.
    """
    first, _ = inventory(before)
    second, issues = inventory(after)
    rows = [f"Revision {issue}" for issue in issues]

    def changes(a: Inventory, b: Inventory, label: str, where: str) -> None:
        for kind, group in a.items():
            for value, lines in group.items():
                missing = len(lines) - len(b.get(kind, {}).get(value, []))
                if missing > 0:
                    shown = value if "\n" not in value else value.split("\n")[0]
                    rows.append(
                        f"{kind} · {label} ×{missing} · {where} lines "
                        f"{', '.join(map(str, lines[:8]))} · {shown[:80]}"
                    )

    changes(first, second, "removed from original", "original")
    changes(second, first, "added in revision", "revision")
    if not rows:
        rows.append("No protected value changes detected.")
        return rows, False
    return rows, True


def read(path: str) -> str:
    """Reads a UTF-8 file of at most 1 MiB.

    Args:
      path: The file to read.

    Returns:
      The file's text, without a byte order mark.

    Raises:
      OSError: The file cannot be read.
      UnicodeDecodeError: The file is not UTF-8.
      ValueError: The file is larger than 1 MiB.
    """
    with open(path, "rb") as handle:
        data = handle.read(MAX_BYTES + 1)
    if len(data) > MAX_BYTES:
        raise ValueError(f"{path} is larger than 1 MiB")
    return data.decode("utf-8-sig")


def main(argv: list[str]) -> int:
    """Runs the command line and returns its exit status."""
    if len(argv) not in (1, 2):
        print(__doc__.strip(), file=sys.stderr)
        return 2
    try:
        texts = [read(path) for path in argv]
    except (OSError, UnicodeDecodeError, ValueError) as error:
        print(f"Cannot read input: {error}", file=sys.stderr)
        return 2
    rows, found = check(texts[0]) if len(texts) == 1 else compare(*texts)
    print(
        "Markdown heuristics only. Check meaning, order and rendered anchors."
    )
    print("\n".join(rows[:LIMIT]))
    if len(rows) > LIMIT:
        print(f"{len(rows) - LIMIT} more rows omitted.")
    return 1 if found else 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
