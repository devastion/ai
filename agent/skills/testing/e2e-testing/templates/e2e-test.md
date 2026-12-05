# End-to-end test skeleton

Optional starting point. Copy the variant that matches the repo, fill the placeholders, and delete the rest. One test per critical journey.

## Journey

- Journey: <user goal in plain words>
- Risk only the assembled system shows: <wiring, configuration, auth, routing, regression>
- Seeded state: <what and how, through API, fixture or command>
- Outcome the user sees: <screen, output or response>

## Browser (Playwright)

```ts
test('<journey in user terms>', async ({ page }) => {
  await <seed state through the API or a fixture>;
  await page.goto('<start url>');
  await page.getByRole('<role>', { name: '<accessible name>' }).click();
  await expect(page.getByRole('<role>', { name: '<outcome>' })).toBeVisible();
});
```

## CLI (Python, unittest)

```python
class <Journey>Test(unittest.TestCase):
    def test_<journey>(self):
        with tempfile.TemporaryDirectory() as tmp:
            env = {**os.environ, "<CONFIG_VAR>": tmp}
            result = subprocess.run([<command>, <args>], env=env, capture_output=True, text=True)

            self.assertEqual(result.returncode, 0)
            self.assertIn("<outcome>", result.stdout)
```
