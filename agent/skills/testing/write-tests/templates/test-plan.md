# Test plan: <target>

Optional. Keep only the rows you need. Every row needs a source; a row without one is a speculative case, so delete it.

| # | Behavior or risk | Source | Boundary | Test | Result |
| --- | --- | --- | --- | --- | --- |
| 1 | <what must be true> | <requirement quote, issue, diff hunk or path:line> | unit, integration or e2e | <file::test name> | <pass, or fail: defect> |

## Not covered

- <behavior>: <why, for example already proven by file::test, or needs approval for a tool>

## Commands

- `<test command>`: <result>

## Defects exposed

- <test>: input <input>, expected <expected>, got <actual>. Not fixed.
