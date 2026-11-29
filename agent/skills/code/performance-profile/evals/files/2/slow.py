import re

LINES = [f"2024-01-01 INFO user={i % 50} action=login ip=10.0.{i % 255}.{i % 7}" for i in range(200000)]


def slugify(s):
    return "-".join(s.lower().split())


def parse(line):
    m = re.match(r"(\S+) (\S+) user=(\d+) action=(\w+)", line)
    return m.groups()


def count_users():
    seen = []
    for line in LINES:
        user = parse(line)[2]
        if user not in seen:
            seen.append(user)
    return len(seen)


if __name__ == "__main__":
    print(count_users())
    print(slugify("Some Title Here"))
