# Integration test skeleton

Optional starting point. Copy the variant that matches the repo, fill the placeholders, and delete the rest. Add a failure case only for a failure the code handles or a named risk.

## Python (unittest)

```python
class <Contract>Test(unittest.TestCase):
    def setUp(self):
        self.<dependency> = <disposable dependency>
        self.addCleanup(<cleanup>)

    def test_<round trip in plain words>(self):
        <act through your code>

        self.assertEqual(<read back through the dependency>, <expected>)
```

## TypeScript (vitest)

```ts
describe('<contract>', () => {
  let dependency: <Type>;

  beforeEach(async () => {
    dependency = await <start disposable dependency>;
  });

  afterEach(async () => {
    await <stop and clean up>;
  });

  it('<round trip in plain words>', async () => {
    await <act through your code>;

    expect(await <read back>).toStrictEqual(<expected>);
  });
});
```

## Contract

- Module: <your code>
- Collaborator: <database, file system, API, queue>
- Crosses the boundary: <query, file, request, message>
- Named risks: <data loss, concurrency, authorization, regression, or none>
