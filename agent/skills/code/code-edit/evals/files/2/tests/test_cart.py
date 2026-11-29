import unittest
from shop.cart import calc_tot
from shop.report import summary

class CartTest(unittest.TestCase):
    def test_total(self):
        self.assertEqual(calc_tot([{"price": 2.5, "qty": 2}]), 5.0)

    def test_summary(self):
        self.assertEqual(summary([{"price": 10, "qty": 1}]), "Total: 12.0")
