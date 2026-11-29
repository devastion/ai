import tomllib

def get_setting(key, default=None):
    with open("settings.toml", "rb") as f:
        data = tomllib.load(f)
    return data.get(key, default)
