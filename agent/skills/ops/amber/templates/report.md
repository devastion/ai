# Review: `<file.ab>`

- Amber version: `<output of amber --version, or "not available">`
- Targets checked: `<bash-4.3, bash-3.2, ...>`
- Validation: `<scripts/validate-script.sh result, or "not run: amber is not installed">`

## Summary

<One or two sentences: overall state, number of findings per severity, and the most important fix.>

## Compiler output

```text
<Paste errors and warnings from `amber check`. Write "none" if the output is clean.>
```

## Findings

Order: error, then risk, then style. Within a severity, order by impact.

### 1. [error] <short title>

- **Location:** `<file.ab>:<line>`
- **Status:** confirmed (compiler output / rule violation) | suspected (not run)
- **Problem:** <what is wrong>
- **Impact:** <what happens: compile failure, wrong output, data loss, ...>
- **Fix:**

  ```amber
  <corrected code>
  ```

### 2. [risk] <short title>

- **Location:** `<file.ab>:<line>`
- **Status:** confirmed | suspected
- **Problem:** <...>
- **Impact:** <...>
- **Fix:** <...>

### 3. [style] <short title>

- **Location:** `<file.ab>:<line>`
- **Problem:** <...>
- **Fix:** <...>

## Not checked

<Anything you could not verify, for example behavior on a target you could not run, or external commands you could not inspect.>
