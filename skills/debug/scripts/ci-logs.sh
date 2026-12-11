#!/usr/bin/env bash
set -euo pipefail

usage() {
  echo 'usage: ci-logs.sh [--pr <number|url> | --run <id> | --commit <ref>] [--lines <n>]' >&2
  exit 2
}

command -v gh >/dev/null || { echo 'gh is not installed: https://cli.github.com' >&2; exit 1; }
gh auth status >/dev/null 2>&1 || { echo 'gh is not logged in: run `gh auth login`' >&2; exit 1; }

pr='' run='' commit='' lines=150
while (($#)); do
  case $1 in
    --pr) pr=${2:?}; shift 2 ;;
    --run) run=${2:?}; shift 2 ;;
    --commit) commit=${2:?}; shift 2 ;;
    --lines) lines=${2:?}; shift 2 ;;
    *) usage ;;
  esac
done
[[ $lines =~ ^[0-9]+$ ]] || usage
(( (${#pr} > 0) + (${#run} > 0) + (${#commit} > 0) <= 1 )) || usage

if [[ -n $run ]]; then
  runs=$run
else
  if [[ -n $pr ]]; then
    sha=$(gh pr view "$pr" --json headRefOid --jq .headRefOid)
  else
    sha=$(git rev-parse "${commit:-HEAD}")
  fi
  list() { gh run list --commit "$sha" --limit 50 --json databaseId,status,conclusion --jq "$1"; }
  runs=$(list '.[] | select(.conclusion == "failure" or .conclusion == "timed_out" or .conclusion == "startup_failure") | .databaseId')
  if [[ -z $runs ]]; then
    echo "no failed runs for ${sha:0:12} ($(list '"\(length) runs, \([.[] | select(.status != "completed")] | length) still running"'))"
    exit 0
  fi
fi

for id in $runs; do
  gh run view "$id" --json workflowName,displayTitle,url,jobs --jq '
    "== \(.workflowName): \(.displayTitle) (\(.url))",
    (.jobs[] | select(.conclusion == "failure" or .conclusion == "timed_out")
      | "failed job: \(.name)" + ([.steps[] | select(.conclusion == "failure") | .name] | if length > 0 then " (step: \(join(", ")))" else "" end))'
  gh run view "$id" --log-failed 2>/dev/null \
    | awk -F'\t' '{ line = $0; sub(/^[^\t]*\t[^\t]*\t/, "", line); sub(/^[0-9T:.-]+Z ?/, "", line); print $1 " | " line }' \
    | tail -n "$lines" \
    || echo "(log unavailable: the run may still be in progress or its logs expired)"
done
