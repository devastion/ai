# Language reference (Amber 0.6.0-alpha)

Failure handling is in `error-handling.md`. Shell commands are in `commands.md`.

## Contents

- Basics
- Types
- Text literals and escapes
- Variables
- Expressions and operators
- Casting with `as`
- Conditions
- Loops
- Arrays
- Functions
- Union types and narrowing
- Imports and visibility
- The main block
- Compiler flags (attributes)

## Basics

- Line comments: `//`. Doc comments: `///` (read by `amber docs`).
- Comments are allowed inside array literals, import lists, parameter and argument lists, and if-chains.
- Statements end at the end of the line. A `;` is accepted, but idiomatic code does not use it.
- Identifiers use snake_case. Constants may use UPPER_SNAKE_CASE. camelCase produces a warning.
- Names that start with `__` are reserved for the compiler.
- Shebang for direct execution: `#!/usr/bin/env amber`, then `chmod +x script.ab` and `./script.ab`.

## Types

| Type | Example | Notes |
|---|---|---|
| `Text` | `"hello {name}"` | Double quotes only. Not subject to globbing. |
| `Int` | `42`, `-1` | 64-bit signed. Uses native shell arithmetic. The preferred numeric type. |
| `Num` | `3.14` | Needs `bc` on the machine that runs the script. Use it only when you need decimals. |
| `Bool` | `true`, `false` | Interpolates as `1` / `0`. |
| `Null` | `null` | The return type for "no value": `: Null`, `: Null?`. |
| `[T]` | `[1, 2]`, `[Text]` | Arrays of one element type. `[Text]` as a value is an empty array of `Text`. |
| Union | `Int \| Text` | Only in function parameter and return types. |

- Arrays cannot be nested: `[[Int]]` and `[a, b]` (where `a`, `b` are arrays) are errors.
- Arrays cannot hold mixed types: `[Int | Text]` is an error.
- Variables cannot have type annotations. `let x: Int = 1` does not exist. A variable's type comes from its initial value.

## Text literals and escapes

| Escape | In `"text"` | In `$ command $` |
|---|---|---|
| `\n`, `\t`, `\r`, `\0` | newline, tab, CR, NUL | the same character is placed in the command source |
| `\\` | `\` | `\` |
| `\{` | literal `{` | literal `{` |
| `\"` | literal `"` | stays `\"` (shell sees `\"`) |
| `\$` | stays `\$` (prints a backslash) | literal `$` (otherwise `$` closes the command) |
| `\` + newline | line continuation (both removed) | line continuation |
| anything else | kept as written, for example `\c` | kept as written |

- A bare `$` in a text literal is already literal: write `"cost: $5"`.
- To pass `\n` to a shell program such as `printf`, write `\\n` inside the command: `$ printf '%s\\n' "{x}" $`.

## Variables

```amber
let name = "John"            // mutable
name = "Rob"                 // reassignment: no keyword, same type
const MAX = 5                // immutable
let [a, b, c] = items        // destructuring declaration
[a, b, c] = ["x", "y", "z"]  // destructuring reassignment
```

- Redeclaring a name in the same scope is an error. This includes a variable with the same name as a function.
- Shadowing in an inner block is allowed. The outer variable is unchanged after the block.
- A `let` that is never reassigned produces a warning: use `const`.
- An unused variable produces a warning.
- Reassigning a `const`, including with `+=`, is an error.
- Destructuring from an array with too few elements stops the script with an out-of-bounds error.
- Duplicate names in one destructuring (`let [a, a] = ...`) are an error.

## Expressions and operators

| Kind | Operators | Operand types |
|---|---|---|
| Arithmetic | `+ - * / %`, unary `-` | `Int`, `Num` |
| Compound assignment | `+= -= *= /= %=` | same as the operator |
| Concatenation | `+` | `Text + Text`, `[T] + [T]` |
| Equality | `== !=` | any type, both sides the same type |
| Ordering | `< > <= >=` | `Int`, `Num`, `Text`, `[Int]`, `[Text]` |
| Logic | `and or not` | `Bool` only |
| Type test | `x is Int`, `x is Int \| Text`, `x is [Int]` | any |
| Ternary | `cond then a else b` | `cond` is `Bool`; `a` and `b` are the same type |

- Both operands must have the same type. The only exception: `Int` with `Num` gives `Num`.
- `Text + Int` is an error. Build mixed text with interpolation: `"total: {count}"`.
- There is no `&&`, `||`, or `!`.
- Text and array ordering is lexical, element by element. A prefix is smaller: `"cat" < "catalog"`.
- Interpolation: `"{expr}"`. Any expression is allowed, and interpolation can nest. Arrays interpolate as space-separated elements.
- Use parentheses to make precedence explicit in mixed expressions.

## Casting with `as`

`as` changes only the compile-time type. It **never converts the value at runtime**.

| Need | Use |
|---|---|
| `Text` to `Int` / `Num` | `parse_int(t)?` / `parse_num(t)?` from `std/text` |
| `Num` to `Int` | `math_floor`, `math_ceil`, `math_round` from `std/math` |
| `Bool` to `Int` | `flag as Int` (gives `0` / `1`) |
| `Int` to `Num` | assignment or arithmetic does it implicitly |
| `Int` / `Num` / `Bool` to `Text` | interpolation: `"{n}"` |
| A union value after an `is` check | `value as Int` inside the narrowed branch |

- `3.7 as Int` compiles without a warning, but the value is still `3.7`. Later `Int` arithmetic on it fails at runtime.
- Casts from `Text` to another type, and some array and `Null` casts, produce a warning. `#[allow_absurd_cast]` silences it. Do not use the flag to hide a conversion that should be a parse.

## Conditions

```amber
if age >= 16 {
    echo("Welcome")
} else {
    echo("No entry")
}

if age >= 16: echo("Welcome")       // one-statement form
else: echo("No entry")

if {                                // if-chain: the first true branch runs
    drink == "water": echo("Water")
    drink == "cola" {
        echo("Cola")
    }
    else: echo("Nothing")
}

const word = count > 1 then "candies" else "candy"
```

- The colon form takes exactly one statement.
- An `if` nested inside an `else` produces a warning that suggests an if-chain.
- A condition that is always true or false produces a dead-code warning.
- In a ternary, both branches must have the same type, and the condition must be `Bool`.

## Loops

```amber
for item in items { }                 // iterate an array
for i, item in items { }              // index and value
for i in 0..5 { }                     // 0, 1, 2, 3, 4
for i in 0..=5 { }                    // 0 ... 5
for i in 5..0 { }                     // 5, 4, 3, 2, 1 (counts down)
for line in lines("in.txt")? { }      // stream a file line by line
while n < 100 { n *= 2 }
loop {                                // infinite loop
    if done: break
}
```

- `break` and `continue` work in every loop.
- Iterating over a non-array value is an error.

## Arrays

- Indexes start at 0: `arr[0]`, `arr[0] = v`.
- Slices: `arr[1..3]` (2 elements), `arr[1..=3]` (3 elements). A slice cannot be assigned to.
- Append: `arr += [v]`. Merge: `a + b` gives a new array.
- `let items = []` is generic until first use. `items += [1]` makes it `[Int]` permanently. To state the type up front, write `let items = [Text]`.
- Ranges (`0..5`) have type `[Int]`.
- **An out-of-bounds index stops the script** with `Index out of bounds (at file:line:col)`. Check `len(arr)` before you use an index that comes from input or arithmetic.
- Negative indexes (`arr[-1]`) are tested only on the `bash-4.3` target. They fail on `ksh` (the bounds check rejects them) and on `bash-3.2`. Do not use them. Write `arr[len(arr) - 1]` or `array_last(arr)?`.
- An index must be an `Int` (or a range for reads).

## Functions

```amber
fun add(a: Int, b: Int = 100): Int {      // parameters with defaults go last
    return a + b
}

fun push_item(ref list: [Text], item: Text): Null {   // ref: pass by reference
    list += [item]
}

fun identity(x) {                         // untyped = generic
    return x
}

pub fun exported_name(): Text {           // pub: importable
    return "ok"
}
```

- Parameter and return types are optional, but declare both. The compiler infers an omitted return type.
- An untyped parameter is generic. The compiler generates one variant for each concrete type used.
- A function body is always parsed. Generic functions are type-checked again for each call type.
- There is no overloading. Two functions with the same name in one scope are an error.
- Duplicate parameter names are an error.
- `ref` arguments must be plain variables: not `arr[0]`, not `arr[0..2]`, not `len(arr)`.
- Recursion is allowed.
- Modifiers apply to calls: `silent foo()`, `trust foo()`, `sudo foo()`.
- Failable functions: see `error-handling.md`.

## Union types and narrowing

```amber
fun describe(value: Int | Text | Bool): Text {
    if {
        value is Int: return "int {value}"
        value is Text: return "text {value}"
        else: return "bool {value}"
    }
}

fun total(items: [Int] | [Text]): Text {
    if items is [Int] {
        return "numbers: {items}"
    }
    return "words: {items}"
}
```

- Unions are allowed in parameter and return types only. Passing a type outside the union is a compile error.
- `is` narrows the type inside the branch, and the `else` branch gets the remaining types.
- A check that can never match produces a dead-code warning.

## Imports and visibility

```amber
import { split, trim } from "std/text"     // named import
import * from "./lib/net.ab"               // every pub function and pub variable
pub import * from "./lib/net.ab"           // re-export from this file
```

- Only `pub` items can be imported: `pub fun`, `pub const`, and `#[allow_public_mutable] pub let`.
- Stdlib paths are `std/<module>`. Local paths are relative, for example `"./lib/net.ab"`.
- `import { * }` and `import { foo, * }` are errors.
- The generated script includes only the imported functions you use.

## The main block

```amber
main {
    echo("Run directly")
}

main(args) {                 // args: [Text], the script arguments
    if len(args) < 1 {
        echo("Usage: tool <path>")
        exit(1)
    }
    const path = args[0]
}
```

- Code inside `main` runs only when the file is executed directly, not when it is imported.
- Code outside `main` always runs, also on import.
- `main` must be at the top level.
- Inside `main`, `?` exits the script with the failing exit code.

## Compiler flags (attributes)

Put a flag on the line above a `fun` (or above `pub let` for `allow_public_mutable`). It applies to that declaration.

| Flag | Effect |
|---|---|
| `#[allow_nested_if_else]` | No suggestion to use an if-chain |
| `#[allow_absurd_cast]` | No warning for casts such as `Text as Int` |
| `#[allow_camel_case]` | No warning for camelCase names |
| `#[allow_dead_code]` | No warning for always-true or always-false conditions |
| `#[allow_public_mutable]` | Allows `pub let` |

Use a flag only with a comment that explains why. Do not add flags to hide real problems.
