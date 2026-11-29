import configparser

def average_width(rows):
    return sum(len(r) for r in rows) / len(rows)

def export(rows, path="out.txt"):
    cfg = configparser.ConfigParser()
    cfg.read("settings.ini")
    sep = cfg.get("export", "sep", fallback=",")
    width = average_width(rows)
    with open(path, "w") as fh:
        fh.write(f"# avg width {width:.1f}\n")
        for r in rows:
            fh.write(sep.join(r) + "\n")

if __name__ == "__main__":
    export([])
