#!/usr/bin/env bash
# The `ci-passed` decision for the weekly / manual full gate (openspec ci-minutes-audit).
# Env: RESULTS = toJSON(needs) of the `ci-passed` job. Every gating job must succeed; a
# failed, cancelled or skipped job fails the verdict.
set -euo pipefail

echo "$RESULTS" | jq -r 'to_entries[] | "\(.key): \(.value.result)"'

failed=$(echo "$RESULTS" | jq -r '[ to_entries[] | select(.value.result != "success") | "\(.key)=\(.value.result)" ] | join(", ")')

# A results table on the run's Summary page (only inside GitHub Actions).
if [ -n "${GITHUB_STEP_SUMMARY:-}" ]; then
  {
    echo "## Verdict: $([ -n "$failed" ] && echo '❌ failed' || echo '✅ passed')"
    echo
    echo "| Job | Result |"
    echo "|---|---|"
    echo "$RESULTS" | jq -r 'to_entries[] | "| `\(.key)` | \(.value.result) |"'
    if [ -n "$failed" ]; then
      echo
      echo "Did not succeed: \`$failed\`"
    fi
  } >> "$GITHUB_STEP_SUMMARY"
fi

if [ -n "$failed" ]; then
  echo "::error title=CI gate failed::Did not succeed: $failed"
  exit 1
fi
