import sqlite3


def open_db(path: str) -> sqlite3.Connection:
    conn = sqlite3.connect(path)
    conn.execute("CREATE TABLE IF NOT EXISTS notes (id INTEGER PRIMARY KEY, body TEXT NOT NULL)")
    return conn


def save_note(conn: sqlite3.Connection, body: str) -> int:
    cursor = conn.execute("INSERT INTO notes (body) VALUES (?)", (body,))
    return cursor.lastrowid


def get_note(conn: sqlite3.Connection, note_id: int) -> str | None:
    row = conn.execute("SELECT body FROM notes WHERE id = ?", (note_id,)).fetchone()
    return row[0] if row else None
