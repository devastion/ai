import time

def with_retry(attempts):
    def deco(fn):
        def wrapper(*a, **kw):
            for i in range(attempts):
                try:
                    return fn(*a, **kw)
                except ConnectionError:
                    time.sleep(2 ** i)
            raise
        return wrapper
    return deco
