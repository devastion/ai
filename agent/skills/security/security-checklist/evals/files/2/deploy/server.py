import logging

logging.basicConfig(level=logging.DEBUG)


def login(req):
    logging.info("login body=%s", req.body)
