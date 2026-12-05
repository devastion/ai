import time
from dataclasses import dataclass


@dataclass(frozen=True)
class Token:
    value: str
    expires_at: float  # Unix time in seconds


def is_expired(token: Token) -> bool:
    """A token is expired from its expires_at instant onwards."""
    return time.time() >= token.expires_at
