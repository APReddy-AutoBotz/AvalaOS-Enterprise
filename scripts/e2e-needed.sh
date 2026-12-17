#!/usr/bin/env bash
# Whether the browser tests are needed (.github/workflows/ci.yml): a pull request that changes only the notes and
# plans (docs/ and Markdown files) needs none (owner, 18 November 2026, to save Actions minutes); everything else does.
# Writes needed=true|false to GITHUB_OUTPUT.  Usage: scripts/e2e-needed.sh <event name> <base ref>
set -euo pipefail
event="${1:-}"; base="${2:-}"
if [ "$event" = "pull_request" ] && [ -n "$base" ]; then
  changed=$(git diff --name-only "origin/$base...HEAD")
  if [ -n "$changed" ] && ! echo "$changed" | grep -qvE '^docs/|\.md$'; then
    echo "Only notes and plans changed; the browser tests are not needed."
    echo "needed=false" >> "$GITHUB_OUTPUT"
    exit 0
  fi
fi
echo "needed=true" >> "$GITHUB_OUTPUT"
