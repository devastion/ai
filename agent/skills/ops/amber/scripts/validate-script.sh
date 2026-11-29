#!/usr/bin/env bash
# Validate an Amber 0.6.0-alpha source file.
#
# Steps: amber check -> amber build (once per target) -> shellcheck (if installed) -> amber test (if the file has test blocks).
#
# usage: validate-script.sh [--target T]... [--strict] [--keep] <file.ab>
#
#   --target T   Target shell: bash, bash-4.3, bash-3.2, zsh, ksh. Repeatable. Default: bash-4.3.
#   --strict     Treat ShellCheck findings and compiler warnings as failures.
#   --keep       Keep the generated scripts and print their location.
#
# Exit codes: 0 = all steps passed, 1 = a step failed, 2 = usage error or missing amber.

set -euo pipefail

usage() {
  sed -n '2,12p' "$0" | sed 's/^# \{0,1\}//'
}

targets=()
strict=0
keep=0
file=""

while [[ "$#" -gt 0 ]]; do
  case "$1" in
  --target)
    [[ "$#" -ge 2 ]] || {
      echo "error: --target needs a value" >&2
      exit 2
    }
    targets+=("$2")
    shift 2
    ;;
  --strict)
    strict=1
    shift
    ;;
  --keep)
    keep=1
    shift
    ;;
  -h | --help)
    usage
    exit 0
    ;;
  -*)
    echo "error: unknown option: $1" >&2
    usage >&2
    exit 2
    ;;
  *)
    [[ -z "$file" ]] || {
      echo "error: only one input file is supported" >&2
      exit 2
    }
    file="$1"
    shift
    ;;
  esac
done

[[ -n "$file" ]] || {
  usage >&2
  exit 2
}
[[ -f "$file" ]] || {
  echo "error: file not found: $file" >&2
  exit 2
}
[[ "${#targets[@]}" -gt 0 ]] || targets=("bash-4.3")

for t in "${targets[@]}"; do
  case "$t" in
  bash | bash-4.3 | bash-3.2 | zsh | ksh) ;;
  bash3.2)
    echo "error: invalid target 'bash3.2'. Use 'bash-3.2'." >&2
    exit 2
    ;;
  *)
    echo "error: invalid target '$t'. Use bash, bash-4.3, bash-3.2, zsh, or ksh." >&2
    exit 2
    ;;
  esac
done

if ! command -v amber >/dev/null 2>&1; then
  echo "error: 'amber' is not installed or not on PATH." >&2
  echo "Install Amber 0.6.0-alpha: https://docs.amber-lang.com/0.6.0-alpha/getting_started/installation" >&2
  exit 2
fi

version="$(amber --version 2>&1 | head -n 1)"
echo "== amber: $version"
case "$version" in
*0.6.*) ;;
*) echo "warning: this skill targets Amber 0.6.0-alpha. Results may differ on this version." >&2 ;;
esac

failures=0
warnings_found=0
out_dir="$(mktemp -d "${TMPDIR:-/tmp}/amber-validate.XXXXXX")"
# shellcheck disable=SC2329 # invoked by the EXIT trap
cleanup() {
  if [[ "$keep" -eq 1 ]]; then
    echo "== generated scripts kept in: $out_dir"
  else
    rm -rf -- "$out_dir"
  fi
}
trap cleanup EXIT

# Runs a command, prints its output, and records a failure if it exits non-zero.
# Sets warnings_found=1 if the output contains a compiler warning.
run_step() {
  local name="$1"
  shift
  echo "== $name"
  local output status=0
  output="$("$@" 2>&1)" || status=$?
  [[ -z "$output" ]] || printf '%s\n' "$output"
  # The exact warning format comes from the compiler's message library, so match loosely.
  if grep -qi 'warn' <<<"$output"; then
    warnings_found=1
  fi
  if [[ "$status" -ne 0 ]]; then
    echo "-- FAILED ($name, exit $status)"
    failures=$((failures + 1))
    return 1
  fi
  echo "-- ok"
  return 0
}

# 1. Type check (once, with the first target).
if ! run_step "check (${targets[0]})" amber check --target "${targets[0]}" "$file"; then
  echo "== stopping: fix compile errors first"
  exit 1
fi

# 2. Build and 3. ShellCheck, once per target.
base="$(basename "$file" .ab)"
for t in "${targets[@]}"; do
  out="$out_dir/$base.$t.sh"
  run_step "build ($t)" amber build --target "$t" "$file" "$out" || continue

  case "$t" in
  zsh)
    echo "== shellcheck ($t): skipped, ShellCheck does not support zsh"
    ;;
  *)
    if command -v shellcheck >/dev/null 2>&1; then
      shell="bash"
      [[ "$t" = "ksh" ]] && shell="ksh"
      echo "== shellcheck ($t)"
      sc_status=0
      shellcheck --shell="$shell" "$out" || sc_status=$?
      if [[ "$sc_status" -ne 0 ]]; then
        if [[ "$strict" -eq 1 ]]; then
          echo "-- FAILED (shellcheck $t)"
          failures=$((failures + 1))
        else
          echo "-- findings reported (not fatal without --strict). Fix the .ab source, not the .sh."
        fi
      else
        echo "-- ok"
      fi
    else
      echo "== shellcheck ($t): skipped, shellcheck is not installed"
    fi
    ;;
  esac
done

# 4. Tests, if the file has test blocks.
if grep -Eq '^[[:space:]]*test([[:space:]]+"[^"]*")?[[:space:]]*\{' "$file"; then
  for t in "${targets[@]}"; do
    run_step "test ($t)" amber test --target "$t" "$file" || true
  done
else
  echo "== test: skipped, no test blocks in $file"
fi

if [[ "$strict" -eq 1 ]] && [[ "$warnings_found" -eq 1 ]]; then
  echo "-- FAILED (compiler warnings with --strict)"
  failures=$((failures + 1))
fi

echo
if [[ "$failures" -eq 0 ]]; then
  echo "RESULT: all steps passed"
  exit 0
fi
echo "RESULT: $failures step(s) failed"
exit 1
