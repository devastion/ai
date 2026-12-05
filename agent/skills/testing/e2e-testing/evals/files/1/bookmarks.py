"""Bookmarks command-line tool.

Usage:
  python bookmarks.py add <url> [--tag TAG]
  python bookmarks.py list [--tag TAG]
  python bookmarks.py remove <number>

Bookmarks are stored in the file named by BOOKMARKS_FILE, default ~/.bookmarks.json.
"""

import argparse
import json
import os
import sys
from pathlib import Path


def _store() -> Path:
    return Path(os.environ.get("BOOKMARKS_FILE", Path.home() / ".bookmarks.json"))


def _load() -> list[dict]:
    path = _store()
    return json.loads(path.read_text()) if path.exists() else []


def _save(items: list[dict]) -> None:
    _store().write_text(json.dumps(items))


def main(argv: list[str]) -> int:
    parser = argparse.ArgumentParser(prog="bookmarks")
    sub = parser.add_subparsers(dest="command", required=True)
    add = sub.add_parser("add")
    add.add_argument("url")
    add.add_argument("--tag")
    show = sub.add_parser("list")
    show.add_argument("--tag")
    remove = sub.add_parser("remove")
    remove.add_argument("number", type=int)
    args = parser.parse_args(argv)

    items = _load()
    if args.command == "add":
        items.append({"url": args.url, "tag": args.tag})
        _save(items)
        print(f"added {len(items)}")
    elif args.command == "list":
        for number, item in enumerate(items, start=1):
            if args.tag is None or item["tag"] == args.tag:
                print(f"{number}. {item['url']}" + (f" [{item['tag']}]" if item["tag"] else ""))
    else:
        if not 1 <= args.number <= len(items):
            print(f"error: no bookmark {args.number}", file=sys.stderr)
            return 1
        removed = items.pop(args.number - 1)
        _save(items)
        print(f"removed {removed['url']}")
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
