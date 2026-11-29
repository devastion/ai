import redis

r = redis.Redis()

def get(sid):
    return r.get(f"sess:{sid}")

def put(sid, data, ttl=1800):
    r.setex(f"sess:{sid}", ttl, data)

def touch(sid, ttl=1800):
    r.expire(f"sess:{sid}", ttl)  # called on every request
