def find_user(conn, email):
    q = "SELECT * FROM users WHERE lower(email) = '" + email.lower() + "'"
    return conn.execute(q).fetchall()

def order_totals(conn, user_ids):
    out = {}
    for uid in user_ids:
        out[uid] = conn.execute(
            "SELECT sum(total) FROM orders WHERE user_id = %s", (uid,)
        ).fetchone()
    return out

def list_events(conn, page):
    return conn.execute(
        "SELECT * FROM events ORDER BY created_at OFFSET %s LIMIT 50", (page * 50,)
    ).fetchall()
