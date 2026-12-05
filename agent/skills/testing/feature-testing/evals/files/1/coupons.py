from dataclasses import dataclass, field
from datetime import date


class CouponError(Exception):
    pass


@dataclass(frozen=True)
class Coupon:
    code: str
    expires_on: date


@dataclass
class Checkout:
    redeemed: set[tuple[str, str]] = field(default_factory=set)

    def apply_coupon(self, customer: str, coupon: Coupon, total: float, today: date) -> float:
        if today > coupon.expires_on:
            raise CouponError("Coupon expired")
        if (customer, coupon.code) in self.redeemed:
            raise CouponError("Coupon already used")
        if total > 50:
            self.redeemed.add((customer, coupon.code))
            return round(total * 0.9, 2)
        return total
