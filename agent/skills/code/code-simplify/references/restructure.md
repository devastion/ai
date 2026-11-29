# Restructure focuses

Three focuses share this file: `inline`, `extract`, `comments`. Use the section that matches the prompt. Steps marked (apply) run only in mode `apply`.

## inline

1. Find wrappers, one-use helpers and pass-through layers (*Deep Modules*: a shallow wrapper adds no depth).
2. Count the callers. Inline only when the indirection adds no behavior, name value or reuse.
3. Check evaluation order, laziness, `this` binding, side effects and error paths.
4. (apply) Use Inline Function, Inline Variable or Inline Class.

## extract

1. Identify the code and the one responsibility that it holds.
2. Follow the project conventions: location, naming, typing and test layout.
3. Design a small interface over hidden detail (*Deep Modules*). Skip parameters and options that no caller needs.
4. (apply) Use Extract Function, Extract Class or Move Function.

## comments

1. List every comment. Classify each as why, what, obsolete or tool directive.
2. Remove redundant, misleading and obsolete comments.
3. Express each what comment through an intention-revealing name, a named constant or a small named function (Rename Variable, Extract Variable, Extract Function).
4. Keep why comments, tool directives and public API doc comments. A repo comment policy wins.
5. (apply) Make the changes.
