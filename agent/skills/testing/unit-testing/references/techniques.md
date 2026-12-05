# Unit testing techniques

## Techniques

| Technique | Use when | How |
| --- | --- | --- |
| Equivalence partitioning | Inputs fall into groups the code treats alike | One case per group that changes the result |
| Boundary values | A rule has a threshold, range or length limit | Test on the edge and one step past it, not every value between |
| Table-driven or parametrized test | Several cases share arrange, act and assert | One test body, one row per case, each row named |
| State transition | The unit has states and events | One case per allowed transition, plus each rejected transition the contract names |
| Property-based test | An invariant holds for every input (round trip, ordering, idempotence) | Use the repo's generator library (fast-check, Hypothesis). Do not add one without approval |
| Error contract | Callers rely on a specific error | Assert the error type or message the caller depends on, not its full text |

## Test doubles

- Fake the clock, randomness and environment by injection: pass `now` or a seed, or use the framework's fake timers.
- Use a stub for a value you cannot produce cheaply. Use a mock (call assertion) only when the call is the behavior, such as "sends exactly one email".
- Do not double a collaborator you own and can construct in memory.

## Do

- Name the test after the behavior: `rejects a code that expired yesterday`.
- Keep arrange short. Extract a builder only when three or more tests need the same setup.
- Assert literal expected values.
- Keep one reason to fail per test.

## Avoid

- Loops and conditionals in a test body. Use a table instead.
- Testing private functions directly. Reach them through the public interface, or they are not part of the contract.
- Sleeps and real time. They make tests slow and flaky.
- Cases added "for completeness" with no behavior behind them.

## Examples

Good: one case per class and edge, literal expected values (Python, unittest).

```python
class DiscountTest(unittest.TestCase):
    def test_no_discount_below_threshold(self):
        self.assertEqual(discount(99), 0)

    def test_discount_starts_at_threshold(self):
        self.assertEqual(discount(100), 10)
```

Avoid: many values from one class, and an expected value computed like the code.

```python
    def test_discounts(self):
        for total in range(100, 1000, 50):
            self.assertEqual(discount(total), total * 0.1)
```

Good: injected clock, edge of the rule (TypeScript, vitest).

```ts
it('treats a token as expired at its expiry instant', () => {
  const token = { expiresAt: 1_000 };
  expect(isExpired(token, 1_000)).toStrictEqual(true);
  expect(isExpired(token, 999)).toStrictEqual(false);
});
```
