from decimal import ROUND_HALF_UP, Decimal


def round_price(amount: Decimal) -> Decimal:
    """Round to whole cents, halves away from zero. Negative amounts are refunds and round the same way."""
    return amount.quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)
