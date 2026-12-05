# Unit test skeleton

Optional starting point. Copy the variant that matches the repo, fill the placeholders, and delete the rest. Add a row or a test only for a listed behavior or risk.

## TypeScript (vitest)

```ts
describe('<unit>', () => {
  it('<behavior in plain words>', () => {
    const input = <input>;

    const result = <unit>(input);

    expect(result).toStrictEqual(<expected>);
  });
});
```

## Python (unittest)

```python
class <Unit>Test(unittest.TestCase):
    def test_<behavior>(self):
        result = <unit>(<input>)

        self.assertEqual(result, <expected>)
```

## Table of cases

| Case | Input class or edge | Expected | Source |
| --- | --- | --- | --- |
| <name> | <class> | <result> | <requirement or risk> |
