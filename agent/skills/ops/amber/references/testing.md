# Testing (Amber 0.6.0-alpha)

## Test blocks

```amber
import { assert, assert_eq } from "std/test"
import { parse_int } from "std/text"

test "parse_int accepts digits" {
    assert_eq(parse_int("42")?, 42)?
}

test "parse_int rejects letters" {
    parse_int("abc") succeeded {
        assert(false)?
    }
}

test {                         // unnamed: at most one per file
    assert(len("abc") == 3)?
}
```

Rules:

- `test` blocks must be at the top level.
- A test name must be a string literal. Duplicate names in one file are an error.
- Only one unnamed test is allowed per file.
- `amber run` and `amber build` skip test blocks. Test blocks in an imported file are also skipped.
- `?` works inside test blocks. A failure through `?` fails the test.

## Always use `?` on assertions

`assert` and `assert_eq` are failable functions: they print a message and `fail 1`. Inside a test block, every call is implicitly trusted, so an unhandled failure is **ignored**.

```amber
test "wrong" {
    assert(1 == 2)        // the failure is ignored ...
    echo("still running") // ... and the test passes
}

test "right" {
    assert(1 == 2)?       // the test fails here
    echo("not reached")
}
```

The same applies to every other failable call in a test. Write `?` on each call whose failure should fail the test.

## Running tests

```sh
amber test                               # every test in every .ab file under the current directory
amber test src/                          # a directory
amber test main.ab                       # one file
amber test . --test-case "parse_int"     # names that START WITH "parse_int"
amber test --target bash-3.2 main.ab     # tests against a specific shell target
```

- A test passes when its generated script exits with code 0.
- `--test-case` is a prefix match on the test name, after trimming spaces.
- Run the tests for every target you ship (see `cli.md`).

## What to test

- Pure functions: parsing, formatting, path building, argument validation.
- Failure paths: confirm that a failable function fails on bad input (use `succeeded { assert(false)? }`, as in the example above).
- Text and array edge cases: empty text, text with spaces, an empty array, a single element.

Put commands with side effects (network, package managers, `sudo`) behind functions, and test only the pure logic around them. When a test needs files, create them inside `temp_dir_create("test.XXXXXX", true, true)?`.
