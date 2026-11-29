from shop.cart import calc_tot

def summary(items):
    # calc_tot includes tax only when passed
    return f"Total: {calc_tot(items, 0.2)}"
