"""Calculate descriptive metrics from one comparable row per LinkedIn post."""

import csv
import json
import sys

COUNTS = ("impressions", "reactions", "comments", "reposts", "followers")


def count(value):
    value = value.strip()
    if not value:
        return None
    if not value.isascii() or not value.isdecimal() or len(value) > 18:
        raise ValueError("expected a nonnegative integer or blank")
    return int(value)


def ratio(numerator, denominator, scale=1):
    if numerator is None or not denominator:
        return None
    return round(scale * numerator / denominator, 6)


def measure(row):
    views, likes, comments, reposts, followers = (count(row[k]) for k in COUNTS)
    parts = (likes, comments, reposts)
    total = None if None in parts else sum(parts)
    return {
        "interaction_percent": ratio(total, views, 100),
        "comments_per_reaction": ratio(comments, likes),
        "impressions_per_follower": ratio(views, followers),
    }


def main():
    rows = csv.DictReader(sys.stdin, strict=True)
    fields = rows.fieldnames or []
    if fields:
        fields[0] = fields[0].removeprefix("\ufeff")
    if len(set(fields)) != len(fields) or not {"post_id", *COUNTS} <= set(fields):
        sys.exit("Provide unique headers including post_id and all five counts.")
    seen = set()
    for row in rows:
        if None in row or None in row.values():
            sys.exit(f"Line {rows.line_num}: unexpected column count.")
        key = row["post_id"].strip()
        if not key or key in seen:
            sys.exit(f"Line {rows.line_num}: missing or duplicate post_id.")
        seen.add(key)
        try:
            values = measure(row)
        except ValueError as error:
            sys.exit(f"Line {rows.line_num}: {error}.")
        print(json.dumps({"line": rows.line_num, **values}, allow_nan=False))
    if not seen:
        sys.exit("No post rows.")


if __name__ == "__main__":
    try:
        main()
    except (csv.Error, UnicodeError):
        sys.exit("Invalid CSV. Use UTF-8 and check quoting.")
