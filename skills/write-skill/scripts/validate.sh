#!/usr/bin/env bash
# Checks skills and prompt templates. A directory holding SKILL.md is a skill;
# a .md file is a prompt template; any other directory is searched one level
# down for both. Exits 1 on any error.
# Usage: validate.sh <skill-dir | template.md | parent-dir>...
set -euo pipefail

status=0
error() { printf '%s: %s\n' "$1" "$2"; status=1; }

# Prints the value of a top-level frontmatter field, or nothing.
field() { awk -v key="$2" '
  NR == 1 && $0 != "---" { exit }
  NR > 1 && $0 == "---" { exit }
  NR > 1 && index($0, key ":") == 1 { sub("^" key ":[[:space:]]*", ""); print; exit }
' "$1"; }

# A plain (unquoted) YAML scalar cannot hold ": " or " #", or start with
# a character YAML reserves.
check_scalar() {
  local file=$1 key=$2 value=$3
  case $value in
    \"*\" | \'*\' | '>'* | '|'*) return ;;
  esac
  if [[ $value == *': '* || $value == *' #'* || $value =~ ^[][{}\&*!%@\`,?:#-] ]]; then
    error "$file" "$key needs quoting (it holds ': ', ' #' or starts with a YAML indicator)"
  fi
}

check_links() {
  local file=$1 dir link
  dir=$(dirname "$file")
  while IFS= read -r link; do
    link=${link%%#*}
    [[ -z $link || $link == *://* || $link == mailto:* ]] && continue
    [[ -e $dir/$link ]] || error "$file" "link target missing: $link"
  done < <(grep -oE '\]\([^)[:space:]]+\)' "$file" | sed -E 's/^\]\((.*)\)$/\1/')
}

targets=()
for target in "$@"; do
  target=${target%/}
  if [[ -d $target && ! -f $target/SKILL.md ]]; then
    for child in "$target"/*; do
      [[ -f $child/SKILL.md || ($child == *.md && -f $child) ]] && targets+=("$child")
    done
  else
    targets+=("$target")
  fi
done
(( ${#targets[@]} > 0 )) || { echo 'no skills or prompt templates found'; exit 1; }

for target in "${targets[@]}"; do
  if [[ -d $target ]]; then
    file=$target/SKILL.md
    if [[ ! -f $file ]]; then
      error "$target" 'no SKILL.md'
      continue
    fi
    [[ $(head -n 1 "$file") == '---' ]] || error "$file" 'no frontmatter'
    name=$(field "$file" name)
    description=$(field "$file" description)
    dirname=$(basename "$target")
    [[ -n $name ]] || error "$file" 'no name'
    [[ $name =~ ^[a-z0-9]+(-[a-z0-9]+)*$ ]] || error "$file" "name '$name' is not lowercase kebab-case"
    (( ${#name} <= 64 )) || error "$file" 'name longer than 64 characters'
    [[ $name == "$dirname" ]] || error "$file" "name '$name' differs from directory '$dirname'"
    [[ -n $description ]] || error "$file" 'no description (Pi skips the skill)'
    (( ${#description} <= 1024 )) || error "$file" 'description longer than 1024 characters'
    check_scalar "$file" description "$description"
    while IFS= read -r doc; do check_links "$doc"; done < <(find "$target" -name '*.md' -not -path '*/templates/*')
  elif [[ -f $target && $target == *.md ]]; then
    description=$(field "$target" description)
    [[ -n $description ]] || error "$target" 'no description (Pi falls back to the first line)'
    check_scalar "$target" description "$description"
    hint=$(field "$target" argument-hint)
    [[ -z $hint ]] || check_scalar "$target" argument-hint "$hint"
  else
    error "$target" 'not a skill directory or a .md template'
  fi
done

exit "$status"
