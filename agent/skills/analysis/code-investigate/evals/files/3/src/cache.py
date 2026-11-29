# Do not remove: sleep works around stale reads from replica lag (INC-212)
import time

def read_after_write(db, key, value):
    db.write(key, value)
    time.sleep(0.5)
    return db.read_replica(key)
