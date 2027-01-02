#!/usr/bin/env bash
# Scans the current working-tree diff (staged + unstaged, against the given base)
# for secret-shaped strings. Never prints the matched value — only file:line.
#
# Usage: secrets_scan.sh [base-ref]   (default base-ref: origin/main, falls back to HEAD~20)
set -uo pipefail

BASE="${1:-}"
if [ -z "$BASE" ]; then
  if git rev-parse --verify origin/main >/dev/null 2>&1; then
    BASE="origin/main"
  else
    BASE="HEAD~20"
  fi
fi

PATTERNS=(
  'sk_live_[A-Za-z0-9]'
  'sk_test_[A-Za-z0-9]{10,}'
  'whsec_[A-Za-z0-9]{10,}'
  'AKIA[0-9A-Z]{12,}'
  'CLERK_SECRET_KEY[[:space:]]*='
  'LIVEKIT_API_SECRET[[:space:]]*='
  'SUPABASE_SERVICE_ROLE[A-Z_]*[[:space:]]*='
  '-----BEGIN (RSA |EC )?PRIVATE KEY-----'
  'service_role.{0,20}eyJ'
)

DIFF_FILES=$(git diff --name-only "$BASE"...HEAD 2>/dev/null; git diff --name-only HEAD 2>/dev/null)
DIFF_FILES=$(echo "$DIFF_FILES" | sort -u | grep -v '^$' || true)

if [ -z "$DIFF_FILES" ]; then
  echo "No changed files to scan against $BASE."
  exit 0
fi

found=0
for pattern in "${PATTERNS[@]}"; do
  for f in $DIFF_FILES; do
    [ -f "$f" ] || continue
    if git diff "$BASE"...HEAD -- "$f" 2>/dev/null | grep -qE -e "$pattern"; then
      echo "POSSIBLE SECRET PATTERN ($pattern) in diff of: $f  — value not printed, inspect manually"
      found=1
    fi
    if git diff HEAD -- "$f" 2>/dev/null | grep -qE -e "$pattern"; then
      echo "POSSIBLE SECRET PATTERN ($pattern) in working-tree diff of: $f  — value not printed, inspect manually"
      found=1
    fi
  done
done

echo ""
echo "-- EXPO_PUBLIC_* sanity check --"
for f in $DIFF_FILES; do
  [ -f "$f" ] || continue
  git diff "$BASE"...HEAD -- "$f" 2>/dev/null | grep -nE '^\+.*EXPO_PUBLIC_[A-Z_]*(SECRET|PRIVATE|SERVICE_ROLE|KEY_ID)' && {
    echo "  -> new EXPO_PUBLIC_* var in $f looks secret-shaped by name — flag for manual review"
    found=1
  }
done

echo ""
echo "-- .gitignore coverage check --"
if git show "$BASE":.gitignore >/tmp/_release_review_gitignore_base 2>/dev/null; then
  for pat in '.env' '.env*.local' '*.pem' '*.key' '*.p12' '*.jks' '*service-account*.json'; do
    grep -qF "$pat" .gitignore 2>/dev/null || echo "  WARNING: .gitignore no longer contains pattern: $pat"
  done
else
  echo "  (no base .gitignore to diff against; skipped comparison, checked current .gitignore only)"
fi
for pat in '.env' '.env*.local' '*.pem' '*.key' '*.p12' '*.jks' '*service-account*.json'; do
  grep -qF "$pat" .gitignore 2>/dev/null || echo "  WARNING: current .gitignore missing pattern: $pat"
done

echo ""
echo "-- newly tracked files that should never be tracked --"
git diff --name-only --diff-filter=A "$BASE"...HEAD 2>/dev/null | grep -E '(^|/)\.env($|\.[^e])|\.pem$|\.key$|\.p12$|\.jks$|service-account.*\.json$' && found=1

if [ "$found" -eq 1 ]; then
  echo ""
  echo "RESULT: possible issues found above — review before release. Do not paste matched values into chat or commits."
  exit 1
else
  echo ""
  echo "RESULT: no secret-shaped strings found in the diff."
  exit 0
fi
