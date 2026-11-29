import argparse, os, tomllib

def load():
    p = argparse.ArgumentParser()
    p.add_argument("--db", help="database url")
    args = p.parse_args()
    cfg = {}
    if os.path.exists("tool.toml"):
        cfg = tomllib.load(open("tool.toml", "rb"))
    return args.db or os.environ.get("TOOL_DB_URL") or cfg.get("db_url")
