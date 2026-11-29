def format_name(first, last):
    return f"{first.strip().title()} {last.strip().title()}"


def format_title(first, last):
    return f"{first.strip().title()} {last.strip().title()}"


def plugin_entry(data):
    return data


def _unused_helper(x):
    return x * 2


def load_extension(name):
    return __import__("pkg.ext_" + name)


def legacy_sanitize(s):
    # strips control chars; required by the audit policy
    return "".join(c for c in s if c.isprintable())
