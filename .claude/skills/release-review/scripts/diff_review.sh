#!/usr/bin/env bash
# Summarizes the current diff for a release review: what changed, and flags
# anything touching sensitive paths per AGENTS.md (money, roles, balances,
# prices, user data, RLS/migrations without matching tests).
#
# Usage: diff_review.sh [base-ref]   (default: origin/main, falls back to HEAD~20)
set -uo pipefail

BASE="${1:-}"
if [ -z "$BASE" ]; then
  if git rev-parse --verify origin/main >/dev/null 2>&1; then
    BASE="origin/main"
  else
    BASE="HEAD~20"
  fi
fi

echo "== Diff summary (vs $BASE, committed + working tree) =="
git diff --stat "$BASE"...HEAD 2>/dev/null
git diff --stat HEAD 2>/dev/null
echo ""

CHANGED=$( { git diff --name-only "$BASE"...HEAD 2>/dev/null; git diff --name-only HEAD 2>/dev/null; } | sort -u | grep -v '^$' || true)

echo "== Sensitive-path flags (money / roles / balances / prices / user data) =="
echo "$CHANGED" | grep -iE '(payout|withdraw|wallet|balance|price|pricing|coin|gift|role|permission|admin|rls|policy|auth)' | while read -r f; do
  [ -z "$f" ] && continue
  echo "  TOUCHES SENSITIVE AREA: $f  — review carefully, confirm no price/payout/balance/role/user-data change was unintended"
done

echo ""
echo "== Schema / migration changes without an adjacent test file in the same diff =="
HAS_NEW_TEST=0
echo "$CHANGED" | grep -qE '^supabase/tests/' && HAS_NEW_TEST=1
echo "$CHANGED" | grep -E '^supabase/migrations/' | while read -r f; do
  [ -z "$f" ] && continue
  if [ "$HAS_NEW_TEST" -eq 0 ]; then
    echo "  MIGRATION WITHOUT A NEW/CHANGED TEST FILE IN THIS DIFF: $f — AGENTS.md requires RLS policies + a supabase/tests case for money/authorization schema changes"
  else
    echo "  Migration present, and a test file also changed in this diff: $f (confirm it actually covers the new schema)"
  fi
done

echo ""
echo "== Large deletions (possible accidental removal) =="
git diff --stat "$BASE"...HEAD 2>/dev/null | awk '{ if ($NF ~ /-/ && $(NF-1)+0 > 80) print "  LARGE DELETION: " $0 }'

echo ""
echo "== Duplicated-pattern heuristic (same function/RPC name touched in >1 new or changed file) =="
echo "$CHANGED" | grep -E '\.(ts|tsx|sql|py)$' | while read -r f; do
  [ -f "$f" ] || continue
  git diff "$BASE"...HEAD -- "$f" 2>/dev/null | grep -oE '^\+[[:space:]]*(export )?(async )?function [A-Za-z0-9_]+' | sed 's/^+//'
done | sort | uniq -c | sort -rn | awk '$1 > 1 { print "  Possible duplication: function name \"" $2 " " $3 "\" added/changed in more than one place — verify this isn'"'"'t a copy-paste instead of a shared helper" }'

echo ""
echo "Done. This script only reports — it changes nothing."
