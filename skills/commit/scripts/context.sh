#!/usr/bin/env bash
set -euo pipefail

root=$(git rev-parse --show-toplevel)
cd "$root"

section() { printf '\n== %s\n' "$1"; }
count() { grep -c . <<<"$1" || true; }
exists() { git rev-parse -q --verify "$1" >/dev/null 2>&1; }

branch=$(git symbolic-ref -q --short HEAD || echo "detached at $(git rev-parse --short HEAD 2>/dev/null || echo 'no commits')")
echo "branch: $branch"

operation=none
if exists MERGE_HEAD; then
  operation=merge
elif [[ -d $(git rev-parse --git-path rebase-merge) || -d $(git rev-parse --git-path rebase-apply) ]]; then
  operation=rebase
elif exists CHERRY_PICK_HEAD; then
  operation=cherry-pick
elif exists REVERT_HEAD; then
  operation=revert
fi
echo "operation in progress: $operation"

staged=$(git diff --cached --name-only)
unstaged=$(git diff --name-only)
untracked=$(git ls-files --others --exclude-standard)
echo "staged files: $(count "$staged")"
echo "unstaged files: $(count "$unstaged")"
echo "untracked files: $(count "$untracked")"

if [[ -n $staged ]]; then
  section 'staged'
  git diff --cached --stat
fi
if [[ -n $unstaged ]]; then
  section 'unstaged'
  git diff --stat
fi
if [[ -n $untracked ]]; then
  section 'untracked'
  printf '%s\n' "$untracked"
fi

section 'recent subjects'
if ! exists HEAD; then
  echo 'no commits yet'
else
  git log --format='%s' -n 20
  section 'style of the last 50 commits'
  git log --format='%s%x1f%b%x1e' -n 50 | awk '
    BEGIN { RS = "\036"; FS = "\037" }
    {
      sub(/^\n+/, "")
      subject = $1
      if (subject == "") next
      total++
      lengths[total] = length(subject)
      if (subject ~ /^[a-z]+(\([^)]+\))?!?: /) {
        conventional++
        type = subject; sub(/[(!:].*/, "", type); types[type]++
        if (match(subject, /^[a-z]+\([^)]+\)/)) { scope = substr(subject, RSTART, RLENGTH); sub(/^[a-z]+\(/, "", scope); sub(/\)$/, "", scope); scopes[scope]++ }
      }
      if (subject ~ /\.$/) period++
      body = $2
      gsub(/(^|\n)[A-Za-z-]+: [^\n]*/, "", body)
      if (body ~ /[^[:space:]]/) bodies++
      n = split($2, lines, "\n")
      for (i = 1; i <= n; i++) if (match(lines[i], /^[A-Z][A-Za-z-]+-by: /)) trailers[substr(lines[i], 1, RLENGTH - 2)]++
    }
    function top(arr,   key, out, best, bestkey, k, i) {
      out = ""
      for (i = 0; i < 5; i++) {
        best = 0
        for (k in arr) if (arr[k] > best) { best = arr[k]; bestkey = k }
        if (best == 0) break
        out = out (out == "" ? "" : ", ") bestkey " (" best ")"
        delete arr[bestkey]
      }
      return out == "" ? "none" : out
    }
    END {
      if (total == 0) { print "no subjects"; exit }
      for (i = 1; i <= total; i++) for (j = i + 1; j <= total; j++) if (lengths[j] < lengths[i]) { t = lengths[i]; lengths[i] = lengths[j]; lengths[j] = t }
      printf "commits read: %d\n", total
      printf "conventional commits: %d of %d\n", conventional, total
      if (conventional) { printf "types: %s\n", top(types); printf "scopes: %s\n", top(scopes) }
      printf "subject length: median %d, longest %d\n", lengths[int((total + 1) / 2)], lengths[total]
      printf "subjects ending with a period: %d of %d\n", period, total
      printf "commits with a body: %d of %d\n", bodies, total
      printf "trailers: %s\n", top(trailers)
    }
  '
fi

section 'written conventions'
found=0
template=$(git config --get commit.template || true)
if [[ -n $template ]]; then
  echo "commit.template: $template"
  found=1
fi
for file in .commitlintrc .commitlintrc.json .commitlintrc.yaml .commitlintrc.yml .commitlintrc.js .commitlintrc.cjs .commitlintrc.mjs .commitlintrc.ts commitlint.config.js commitlint.config.cjs commitlint.config.mjs commitlint.config.ts .gitmessage .czrc .cz.toml; do
  if [[ -f $file ]]; then
    echo "$file"
    found=1
  fi
done
if [[ -f package.json ]] && grep -q '"commitlint"' package.json; then
  echo 'package.json: commitlint'
  found=1
fi
for file in AGENTS.md CLAUDE.md CONTRIBUTING.md .github/CONTRIBUTING.md docs/CONTRIBUTING.md; do
  [[ -f $file ]] || continue
  matches=$(grep -inE '^#+ .*commit|commit message' "$file" | head -n 3 || true)
  if [[ -n $matches ]]; then
    while IFS= read -r line; do echo "$file:$line"; done <<<"$matches"
    found=1
  fi
done
(( found )) || echo 'none found'
exit 0
