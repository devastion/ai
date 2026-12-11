---
name: deslop
description: Strip needless complexity from a change you just made, such as single-use abstractions, unused options, special cases, duplicated logic, unreachable guards, narrating comments and drive-by edits. Use after implementing a code change, before reporting it done.
---

# deslop

Agents add code by default and rarely take it out. This pass takes it out of your own change: it only removes code,
reverts it, or replaces it with an existing helper or path. Anything that needs new code goes in the report.

1. Find the scope: run `bash <this skill's directory>/scripts/scope.sh [base]` from the repository root. It prints the
   base and, per changed file, the line ranges the change added, from the branch's merge base with the default branch
   (or `HEAD` on the default branch) through the uncommitted work. Pass the commit the task started from as `base`
   when the branch holds earlier work. Done when you know which lines are yours; leave everything else alone.
2. Before editing, list every item the change adds of the kinds in [the inventory](references/inventory.md), each with
   `file:line` and its count (call sites, implementations, callers passing a non-default value). Done when the list
   covers all ten kinds, empty kinds included.
3. Judge each item by its kind's test. Keep it only with evidence you can point at (`file:line`); without evidence it
   goes. When removing it would change behaviour someone could rely on, keep it and report it.
4. Remove, revert and inline what failed, then run the checks the task already used (build, tests, lint). When a check
   breaks, the code was load-bearing: restore it and note the evidence you missed. Done when the checks pass again.
5. Report with [the report template](templates/report.md): removed items with the net line change, kept items whose
   reason is not obvious, what the user should decide, and what the change now does.

Adapted from ferologics' [deslop](https://github.com/ferologics/pi-skills/blob/main/deslop/SKILL.md) skill (MIT, see
[LICENSE](LICENSE)).
