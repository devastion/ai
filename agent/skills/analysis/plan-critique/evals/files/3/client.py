import time
import requests

TIMEOUT = 10
MAX_RETRIES = 3

def fetch(url):
    for attempt in range(MAX_RETRIES):
        try:
            resp = requests.get(url, timeout=TIMEOUT)
            resp.raise_for_status()
            return resp
        except requests.exceptions.ConnectionError:
            time.sleep(2 ** attempt)
    raise RuntimeError("gave up")
