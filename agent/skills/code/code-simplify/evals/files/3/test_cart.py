from cart import price_with_tax, price_with_tax_for_eu, price_with_tax_for_uk

assert price_with_tax(10) == 12.0
assert price_with_tax_for_eu(10) == 12.0
assert price_with_tax_for_uk(10) == 12.0
print('ok')
