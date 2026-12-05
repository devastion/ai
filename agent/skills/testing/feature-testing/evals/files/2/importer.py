import csv
from dataclasses import dataclass, field
from pathlib import Path


@dataclass
class ImportResult:
    contacts: list[tuple[str, str]] = field(default_factory=list)
    skipped_lines: list[int] = field(default_factory=list)


def import_contacts(path: Path) -> ImportResult:
    result = ImportResult()
    with open(path, newline="") as handle:
        for line, row in enumerate(csv.DictReader(handle), start=2):
            email = (row.get("email") or "").strip()
            if not email:
                result.skipped_lines.append(line)
                continue
            result.contacts.append((row["name"].strip(), email))
    return result
