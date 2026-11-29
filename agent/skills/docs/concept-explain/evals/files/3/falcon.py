import os, json

DROP = os.environ.get("FALCON_DROP", "drop")
SCH = json.load(open(os.environ.get("FALCON_SCH", "sch.json")))

def ingest(name):
    data = json.load(open(os.path.join(DROP, name)))
    missing = [k for k in SCH["required"] if k not in data]
    if missing:
        return ("PEN", missing)
    return ("DQ", data)
