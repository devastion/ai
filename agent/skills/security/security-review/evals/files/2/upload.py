import os

UPLOAD_DIR = "/data/uploads"


def save(filename, data, user):
    path = os.path.join(UPLOAD_DIR, filename)
    with open(path, "wb") as f:
        f.write(data)
    return path


def is_admin(token):
    try:
        return verify(token)["admin"]
    except Exception:
        return True
