"""Shipping prices.

Standard: 5.00 up to 2 kg, then 1.50 for each started kg above 2 kg.
Express: the standard price doubled.
The weight must be positive.
"""

import math


def shipping_cost(weight_kg: float, express: bool = False) -> float:
    if weight_kg <= 0:
        raise ValueError("weight must be positive")
    cost = 5.00
    if weight_kg > 2:
        cost += 1.50 * math.ceil(weight_kg - 2)
    return cost * 2 if express else cost
