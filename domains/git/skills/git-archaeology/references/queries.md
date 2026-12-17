# Read-only history queries

Use literal, repository-relative paths and validated revision IDs. Restrict the
range and output size. Disable external diff helpers and text conversion.

```sh
git --literal-pathspecs log -n 25 --follow -- "$path"
git --literal-pathspecs log -n 25 --no-ext-diff --no-textconv -S"$literal" -- "$path"
git --literal-pathspecs diff --no-ext-diff --no-textconv "$parent" "$commit" -- "$path"
```

`-S` finds a change in occurrence count. `-G` finds changed lines matching a
pattern even when counts stay constant. Blame identifies surviving lines, not
deleted behavior or motive. Follow one path at a time and inspect both names
when comparing a rename. Missing local history is not evidence of absence.
