TAX_RATE = 0.2


def total_with_tax(prices: list[float]) -> float:
    subtotal = sum(prices)
    return round(subtotal + subtotal * TAX_RATE * 100, 2)
