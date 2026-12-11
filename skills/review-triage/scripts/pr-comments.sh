#!/usr/bin/env bash
set -euo pipefail

command -v gh >/dev/null || { echo 'gh is not installed: https://cli.github.com' >&2; exit 1; }
gh auth status >/dev/null 2>&1 || { echo 'gh is not logged in: run `gh auth login`' >&2; exit 1; }

pr=${1:-}
if ! url=$(gh pr view ${pr:+"$pr"} --json url --jq .url 2>/dev/null); then
  echo "no pull request found for ${pr:-the current branch}" >&2
  exit 1
fi
IFS=/ read -r _ _ _ owner name _ number <<<"$url"

query='
query($owner: String!, $name: String!, $number: Int!, $after: String) {
  repository(owner: $owner, name: $name) {
    pullRequest(number: $number) {
      reviewThreads(first: 100, after: $after) {
        pageInfo { hasNextPage endCursor }
        nodes {
          isResolved
          isOutdated
          path
          line
          originalLine
          comments(first: 50) { nodes { author { login } body } }
        }
      }
    }
  }
}'

format='.data.repository.pullRequest.reviewThreads.nodes[]
  | select(.isResolved | not)
  | "== \(.path):\(.line // .originalLine)\(if .isOutdated then " (outdated)" else "" end)\n"
    + ([.comments.nodes[] | "-- \(.author.login // "ghost")\n\(.body)"] | join("\n"))
    + "\n"'

echo "pull request #$number ($owner/$name): unresolved review threads"
gh api graphql --paginate -F owner="$owner" -F name="$name" -F number="$number" -f query="$query" --jq "$format"

echo "pull request #$number: review summaries and comments"
gh pr view "$url" --json reviews,comments --jq '
  ([.reviews[] | select(.body != "") | "== review by \(.author.login) (\(.state))\n\(.body)\n"]
   + [.comments[] | "== comment by \(.author.login)\n\(.body)\n"])
  | .[]'
