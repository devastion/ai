import argparse


def parse_args(argv: list[str]) -> argparse.Namespace:
    """Parse `report [--since YYYY-MM-DD] [--format text|csv] PATH`. --format defaults to text."""
    parser = argparse.ArgumentParser(prog="report")
    parser.add_argument("--since")
    parser.add_argument("--format", choices=["text", "csv"], default="text")
    parser.add_argument("path")
    return parser.parse_args(argv)


def main(argv: list[str]) -> int:
    args = parse_args(argv)
    print(f"report {args.path} since={args.since} format={args.format}")
    return 0
