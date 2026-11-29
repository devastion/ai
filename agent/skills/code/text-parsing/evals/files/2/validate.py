import re

# hangs on long near-miss input
PAT = re.compile(r'^(\w+\s?)+$')


def is_words(s):
    return bool(PAT.match(s))


if __name__ == "__main__":
    print(is_words("hello world"))
    print(is_words("a" * 40 + "!"))
