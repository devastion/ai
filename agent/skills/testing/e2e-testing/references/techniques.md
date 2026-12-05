# End-to-end testing techniques

## Techniques

| Technique | Use when | How |
| --- | --- | --- |
| Journey selection | Choosing what to test | Rank flows by cost of failure: sign-in and access, money, data deletion, the main path of the product, flows with past regressions. Take the top few |
| Seed through the back door | The journey needs existing state | Create users and records through the API, a fixture or a command, not by clicking through setup screens |
| Stable locators | Browser tests | Prefer role and accessible name, then label, then a `data-testid`. Avoid CSS chains and XPath |
| Condition waits | Anything asynchronous | Wait for an element, a response or a file to appear, with a deadline. Use the tool's auto-waiting assertions |
| Isolated environment | Every run | Unique user and data per test, a temporary home directory or config, cleanup in teardown |
| CLI journey | The product is a command-line tool | Spawn the real binary with a temporary working directory and environment, assert exit code, stdout and the files it wrote |
| Failure artefacts | Debugging flakes | Keep traces, screenshots or logs on failure only |
| Smoke test | After a deploy | One short journey that proves the system is up and wired, run against the test environment |

## Do

- Write the journey in user terms: `user signs up and sees the dashboard`.
- Share a page object or helper only when two or more journeys use it.
- Quarantine a flaky test with an issue link and fix it; do not delete or retry it into green.
- Keep each test independent so the runner can parallelize.

## Avoid

- One end-to-end test per validation rule, field or error message.
- Asserting on exact copy, pixel layout or CSS classes unless that is the requirement.
- Depending on test order or on data another test left behind.
- Real third-party payments, email or SMS. Use their sandbox or a local stub.

## Examples

Good: one CLI journey in a temporary directory (Python, unittest).

```python
class TodoJourneyTest(unittest.TestCase):
    def test_user_adds_lists_and_completes_a_todo(self):
        with tempfile.TemporaryDirectory() as tmp:
            env = {**os.environ, "TODO_FILE": os.path.join(tmp, "todos.json")}

            def run(*args):
                return subprocess.run([sys.executable, "todo.py", *args], env=env, capture_output=True, text=True, check=True)

            run("add", "buy milk")
            self.assertIn("buy milk", run("list").stdout)
            run("done", "1")
            self.assertIn("[x] buy milk", run("list").stdout)
```

Good: stable locators and condition waits (TypeScript, Playwright).

```ts
test('user signs in and sees their projects', async ({ page }) => {
  await page.goto('/login');
  await page.getByLabel('Email').fill(user.email);
  await page.getByLabel('Password').fill(user.password);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.getByRole('heading', { name: 'Projects' })).toBeVisible();
});
```

Avoid: fixed sleep and a brittle selector.

```ts
await page.click('div.form > button:nth-child(3)');
await page.waitForTimeout(3000);
```
