import json
from pathlib import Path


def load_settings(path: Path) -> dict:
    if not path.exists():
        return {}
    return json.loads(path.read_text())


def save_settings(path: Path, settings: dict) -> None:
    with open(path, "w") as handle:
        json.dump(settings, handle, indent=2)
