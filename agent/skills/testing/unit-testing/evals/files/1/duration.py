import re

_PART = re.compile(r"(\d+)([hms])")
_SECONDS = {"h": 3600, "m": 60, "s": 1}


def parse_duration(text: str) -> int:
    """Return the number of seconds in a duration such as "1h30m" or "45s".

    Units are h, m and s, each at most once and in that order.
    An empty string, an unknown unit or units out of order raise ValueError.
    """
    if not text:
        raise ValueError("empty duration")
    parts = _PART.findall(text)
    if "".join(n + u for n, u in parts) != text:
        raise ValueError(f"invalid duration: {text!r}")
    units = [u for _, u in parts]
    if units != sorted(set(units), key="hms".index):
        raise ValueError(f"units out of order: {text!r}")
    return sum(int(n) * _SECONDS[u] for n, u in parts)
