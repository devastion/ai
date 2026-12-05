"""Create an account from the command line: python signup.py <username>"""

import re
import sys

RESERVED = {"admin", "root", "support"}
_PATTERN = re.compile(r"[a-z_][a-z0-9_]{2,19}")


def validate_username(name: str) -> str | None:
    """Return the reason the name is invalid, or None when it is valid.

    Rules: 3 to 20 characters; lowercase letters, digits and underscore;
    must not start with a digit; must not be a reserved name.
    """
    if not 3 <= len(name) <= 20:
        return "must be 3 to 20 characters"
    if not _PATTERN.fullmatch(name):
        return "use lowercase letters, digits and underscore, not starting with a digit"
    if name in RESERVED:
        return "is reserved"
    return None


def main(argv: list[str]) -> int:
    if len(argv) != 1:
        print("usage: signup.py <username>", file=sys.stderr)
        return 2
    reason = validate_username(argv[0])
    if reason:
        print(f"error: username {reason}", file=sys.stderr)
        return 1
    print(f"created {argv[0]}")
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
