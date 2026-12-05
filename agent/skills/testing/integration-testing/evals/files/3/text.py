import re


def slugify(title: str) -> str:
    """Lowercase the title, replace each run of non-alphanumeric characters with one hyphen, and trim hyphens."""
    return re.sub(r"[^a-z0-9]+", "-", title.lower()).strip("-")
