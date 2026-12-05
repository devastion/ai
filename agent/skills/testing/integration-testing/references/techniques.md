# Integration testing techniques

## Techniques

| Technique | Use when | How |
| --- | --- | --- |
| Round trip | Code writes and reads through a collaborator | Write through your API, read back through the collaborator or your API, compare |
| Disposable dependency | A real database, broker or service is needed | Use the repo's test database, a container the repo already runs, or an embedded engine with the same dialect |
| Transaction per test | Tests share one database | Open a transaction in setup and roll it back in teardown, or truncate the tables the test touched |
| Temporary directory | Code reads or writes files | One fresh directory per test; point the code at it through a parameter or environment variable |
| Local fake server | Code calls an HTTP API you do not own | Start a server on port 0 that returns a recorded response; assert on the request it received |
| Contract test | Two services you own talk over an API | Check the provider against the consumer's recorded expectations instead of running both end to end |
| Fault injection | A named risk is a failed or partial operation | Make the collaborator fail mid-operation (closed connection, write error) and assert the prior state survives |
| Concurrency test | A named risk is a lost update or double write | Run two operations against the real store with a barrier, then assert the final state |

## Do

- Read the effect back through the collaborator, not through the object that wrote it, when the risk is in persistence.
- Keep setup in fixtures with the narrowest scope that stays fast.
- Give each test unique keys or names so parallel runs do not collide.
- Record which real dependency the test needs, so CI provides it.

## Avoid

- Asserting on the SQL string or the exact HTTP call when the stored or returned result is what matters.
- Retesting validation and calculation branches here. One case per contract is enough.
- Network calls to third-party or production services, and real credentials in fixtures.
- Fixed sleeps. Poll for the condition with a deadline.

## Examples

Good: real SQLite, fresh database per test, contract and one named risk (Python, unittest).

```python
class UserStoreTest(unittest.TestCase):
    def setUp(self):
        self.store = UserStore(sqlite3.connect(":memory:"))

    def test_saved_user_can_be_found_by_email(self):
        self.store.create("ada@example.com")
        self.assertEqual(self.store.get_by_email("ada@example.com").email, "ada@example.com")

    def test_rejects_a_second_user_with_the_same_email(self):
        self.store.create("ada@example.com")
        with self.assertRaises(DuplicateEmail):
            self.store.create("ada@example.com")
```

Good: a failed import leaves no partial rows (data loss risk).

```python
    def test_failed_import_leaves_no_partial_rows(self):
        rows = [("ada@example.com",), (None,)]  # the second row violates NOT NULL
        with self.assertRaises(sqlite3.IntegrityError):
            self.store.import_users(rows)
        self.assertEqual(self.store.count(), 0)
```

Avoid: mocking the database in a repository test.

```python
    def test_create(self):
        conn = mock.Mock()
        UserStore(conn).create("ada@example.com")
        conn.execute.assert_called_once()
```
