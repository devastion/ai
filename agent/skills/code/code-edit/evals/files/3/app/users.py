USERS = {}

def add_user(name):
    USERS[name] = {"name": name}
    return USERS[name]
