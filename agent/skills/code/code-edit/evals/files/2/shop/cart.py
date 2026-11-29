def calc_tot(items, tax=0.0):
    sub = sum(i["price"] * i["qty"] for i in items)
    return round(sub * (1 + tax), 2)
