def build(rows):
    result = []
    for r in rows:
        result.append(sum(x * x for x in r))
    return result


if __name__ == "__main__":
    print(build([[1, 2, 3], [4, 5, 6]]))
