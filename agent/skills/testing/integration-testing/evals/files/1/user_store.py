import sqlite3
from dataclasses import dataclass


class DuplicateEmail(Exception):
    pass


@dataclass(frozen=True)
class User:
    id: int
    email: str


class UserStore:
    def __init__(self, conn: sqlite3.Connection) -> None:
        self._conn = conn
        conn.execute(
            "CREATE TABLE IF NOT EXISTS users (id INTEGER PRIMARY KEY, email TEXT NOT NULL UNIQUE)"
        )

    def create(self, email: str) -> User:
        normalized = email.strip().lower()
        try:
            with self._conn:
                cursor = self._conn.execute("INSERT INTO users (email) VALUES (?)", (normalized,))
        except sqlite3.IntegrityError as error:
            raise DuplicateEmail(normalized) from error
        return User(cursor.lastrowid, normalized)

    def get_by_email(self, email: str) -> User | None:
        row = self._conn.execute(
            "SELECT id, email FROM users WHERE email = ?", (email.strip().lower(),)
        ).fetchone()
        return User(*row) if row else None
