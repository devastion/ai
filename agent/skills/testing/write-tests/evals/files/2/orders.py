import sqlite3


def connect(path: str = ":memory:") -> sqlite3.Connection:
    conn = sqlite3.connect(path)
    conn.execute(
        "CREATE TABLE IF NOT EXISTS orders (order_id TEXT NOT NULL, customer TEXT NOT NULL, amount_cents INTEGER NOT NULL)"
    )
    return conn


def place_order(conn: sqlite3.Connection, order_id: str, customer: str, amount_cents: int) -> None:
    """Store an order. The checkout page calls this once per click on Pay."""
    with conn:
        conn.execute(
            "INSERT INTO orders (order_id, customer, amount_cents) VALUES (?, ?, ?)",
            (order_id, customer, amount_cents),
        )


def orders_for(conn: sqlite3.Connection, customer: str) -> list[tuple[str, int]]:
    rows = conn.execute(
        "SELECT order_id, amount_cents FROM orders WHERE customer = ? ORDER BY order_id", (customer,)
    )
    return list(rows)
