from src.pricing import apply_discount, cart_total


def test_simple():
    assert apply_discount(1000, 10) == 900


def test_cart_total_rounds_once():
    # 3 items at 333 cents with 10% off: 999 * 0.9 = 899.1 -> 899
    assert cart_total([333, 333, 333], 10) == 899
