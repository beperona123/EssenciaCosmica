#!/usr/bin/env bash
# The `ci-passed` decision (openspec ci-docs-only-fast-path design D4, ci-minutes-audit).
# Env: RESULTS = toJSON(needs) of the `ci-passed` job; CODE = the `changes` job's `code`
# output.
#
# `changes` (plan + OpenSpec validation) must always succeed. Every other job is a code
# check: it must succeed when CODE is `true`, and must be `skipped` when CODE is `false`
# (docs-only change, or a push to `main` whose PR already tested that exact code). Anything
# else — including a check skipped when it should have run — fails the gate. Which steps run
# inside the code-check job (build, e2e) is decided by the same `changes` outputs, so the
# job's own success covers them.
set -euo pipefail

echo "$RESULTS" | jq -r 'to_entries[] | "\(.key): \(.value.result)"'
echo "code: ${CODE:-<unset>}"

failed=$(echo "$RESULTS" | jq -r --arg code "${CODE:-}" '
  def expect_run(flag): if flag == "false" then .value.result != "skipped" else .value.result != "success" end;
  [ to_entries[]
    | select(
        if .key == "changes" then .value.result != "success"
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
