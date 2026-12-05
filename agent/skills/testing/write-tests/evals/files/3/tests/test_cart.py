import os
import sys
import unittest

sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))
from cart import total_with_tax


class CartTest(unittest.TestCase):
    def test_total_with_tax(self):
        self.assertEqual(total_with_tax([10.0, 5.0]), 18.0)


if __name__ == "__main__":
    unittest.main()
