import os
from retry import with_retry

API_KEY = os.environ["BILLING_API_KEY"]

def charge(customer_id, cents):
    return _post("/charges", {"customer": customer_id, "amount": cents})

@with_retry(attempts=3)
def _post(path, body):
    from http_client import send
    return send("POST", path, body, key=API_KEY)
