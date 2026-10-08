#!/usr/bin/env bash
# The `ci-passed` decision (openspec ci-docs-only-fast-path design D4, e2e-ci-sharding).
# Env: RESULTS = toJSON(needs) of the `ci-passed` job; CODE and E2E = the `changes` job's
# `code` and `e2e` outputs.
#
# `changes` and `openspec` must always succeed. The e2e jobs (`build`, `e2e`) must succeed
# when E2E is `true`, and must be `skipped` otherwise (docs-only PR, or a push to `main`
# whose PR already ran e2e). Every other job is a code check: it must succeed when CODE is
# `true`, and must be `skipped` when CODE is `false`. Anything else — including a check
# skipped when it should have run — fails the gate.
set -euo pipefail

echo "$RESULTS" | jq -r 'to_entries[] | "\(.key): \(.value.result)"'
echo "code: ${CODE:-<unset>}, e2e: ${E2E:-<unset>}"

failed=$(echo "$RESULTS" | jq -r --arg code "${CODE:-}" --arg e2e "${E2E:-}" '
  def expect_run(flag): if flag == "false" then .value.result != "skipped" else .value.result != "success" end;
  [ to_entries[]
    | select(
        if .key == "changes" or .key == "openspec" then .value.result != "success"
        elif .key == "build" or .key == "e2e" then expect_run($e2e)
        else expect_run($code)
        end)
    | "\(.key)=\(.value.result)" ]
  | join(", ")')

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
      echo "Did not succeed as expected: \`$failed\`"
    fi
  } >> "$GITHUB_STEP_SUMMARY"
fi

if [ -n "$failed" ]; then
  echo "::error title=CI gate failed::Did not succeed: $failed"
  exit 1
fi
