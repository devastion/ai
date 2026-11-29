import argparse


def main():
    p = argparse.ArgumentParser(prog="tidy", description="Normalize whitespace in text files")
    p.add_argument("path")
    p.add_argument("--tabs", type=int, default=4, help="spaces per tab")
    p.add_argument("--dry-run", action="store_true", help="print changes, do not write")
    a = p.parse_args()
    print(a)


if __name__ == "__main__":
    main()
