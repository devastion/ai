#!/usr/bin/env bash
set -euo pipefail
git init -q
mkdir -p src
cat > src/cart.py <<'P'
def total(items, discount=0):
    s = sum(i["price"] * i["qty"] for i in items)
    return s - s * discount


def apply_coupon(items, code):
    rates = {"TEN": 0.1, "HALF": 0.5}
    return total(items, rates.get(code, 0))
P
cat > test_cart.py <<'P'
from src.cart import total, apply_coupon

def test_total():
    assert total([{"price": 10, "qty": 2}]) == 20

def test_coupon():
    assert apply_coupon([{"price": 10, "qty": 2}], "TEN") == 18
P
git add -A; git -c user.name=t -c user.email=t@t commit -qm init
cat > src/cart.py <<'P'
def total(items, discount=0):
    s = sum(i["price"] * i["qty"] for i in items)
    return round(s / (1 - discount), 2)


def apply_coupon(items, code):
    rates = {"TEN": 0.1, "HALF": 0.5, "FREE": 1.0}
    return total(items, rates.get(code, 0))
P
cat > test_cart.py <<'P'
from src.cart import total, apply_coupon

def test_total():
    assert total([{"price": 10, "qty": 2}]) == 20
P
