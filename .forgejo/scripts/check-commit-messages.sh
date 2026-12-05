#!/usr/bin/env bash
# Enforces the Conventional Commits format from CONTRIBUTING.md ("Commit conventions") on every commit a pull request introduces, catching a malformed message before merge, since the mandatory scope is the only thing tying commit history back to the part of the codebase it touched.

set -eu

: "${BASE_SHA:?BASE_SHA must be set to the pull request's base commit}"
: "${HEAD_SHA:?HEAD_SHA must be set to the pull request's head commit}"

# Keep this in sync with CONTRIBUTING.md's "Commit conventions" section.
TYPES="feat|fix|refactor|perf|docs|test|chore|build|ci"
SCOPES="commands|events|services|models|core|utils|locales|docker|repo"
PATTERN="^(${TYPES})\((${SCOPES})\)!?: .+"

violations=""
while IFS= read -r commit; do
  [ -z "$commit" ] && continue
  subject=$(git log -1 --format=%s "$commit")

  # Merge commits and reverts are tool-generated, not authored to this convention.
  case "$subject" in
    "Merge "* | 'Revert "'*) continue ;;
  esac

  if ! echo "$subject" | grep -qE "$PATTERN"; then
    violations="${violations}${commit:0:7} ${subject}"$'\n'
  fi
done < <(git rev-list "${BASE_SHA}..${HEAD_SHA}")

if [ -n "$violations" ]; then
  echo "::error::One or more commits do not follow the Conventional Commits format required by CONTRIBUTING.md ('<type>(<scope>): <subject>', scope one of: ${SCOPES//|/, }):"
  while IFS= read -r line; do
    [ -z "$line" ] && continue
    echo "  - $line"
  done <<< "$violations"
  echo "Fix: reword the offending commit(s) (git commit --amend, or an interactive rebase for older ones) to match the format. See CONTRIBUTING.md's 'Commit conventions' section."
  exit 1
fi

echo "All commits in this pull request follow the Conventional Commits format."
