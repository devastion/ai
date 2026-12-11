"""Sample module."""

__all__ = ["greet", "Counter"]

LIMIT = 3


def greet(name):
    return "Hello, " + name


def _helper():
    return 1


class Counter:
    def __init__(self, start):
        self.count = start

    @property
    def double(self):
        return self.count * 2
