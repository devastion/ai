def apply_discount(price_cents, percent):
    """Return price after percent discount, in whole cents."""
    discounted = price_cents * (100 - percent) / 100
    return int(discounted)


def cart_total(items, percent=0):
    total = 0
    for price in items:
        total += apply_discount(price, percent)
    return total
