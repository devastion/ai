import sqlite3
import time

db = sqlite3.connect(":memory:")
db.execute("create table authors (id integer primary key, name text)")
db.execute("create table books (id integer primary key, author_id integer, title text)")
for a in range(300):
    db.execute("insert into authors values (?, ?)", (a, f"author{a}"))
    for b in range(20):
        db.execute("insert into books values (?, ?, ?)", (a * 20 + b, a, f"title{a}-{b}"))


def render_title(t):
    return t.upper()


def report():
    out = []
    for (aid, name) in db.execute("select id, name from authors").fetchall():
        rows = db.execute("select title from books where author_id = ?", (aid,)).fetchall()
        out.append((name, [render_title(r[0]) for r in rows]))
    return out


if __name__ == "__main__":
    t = time.perf_counter()
    report()
    print(f"{time.perf_counter() - t:.4f}s")
