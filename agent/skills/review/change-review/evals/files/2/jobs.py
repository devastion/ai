import threading

counter = {"done": 0}
cache = {}


def get_user(uid, fetch):
    if uid not in cache:
        cache[uid] = fetch(uid)
    return cache[uid]


def run_jobs(jobs):
    def work(j):
        j()
        counter["done"] += 1

    threads = [threading.Thread(target=work, args=(j,)) for j in jobs]
    for t in threads:
        t.start()
    return counter["done"]
