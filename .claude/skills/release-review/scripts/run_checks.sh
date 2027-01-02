#!/usr/bin/env bash
# Runs AGENTS.md's "Definition of done" checklist, exactly, and reports pass/fail per step.
# Never auto-fixes failures and never deploys anything. Read-only / test-only.
set -uo pipefail
cd "$(dirname "$0")/../../../.." || exit 1

declare -a NAMES=()
declare -a RESULTS=()

run_step() {
  local name="$1"; shift
  echo "== $name =="
  if "$@" ; then
    NAMES+=("$name"); RESULTS+=("PASS")
  else
    NAMES+=("$name"); RESULTS+=("FAIL")
  fi
  echo ""
}

run_step "check:duplicates" npm run check:duplicates
run_step "typecheck"        npm run typecheck
run_step "lint"             npm run lint
run_step "test"             npm test
run_step "build:web"        npm run build:web
if [ "$(id -u)" = "0" ] && command -v su >/dev/null 2>&1 && id postgres >/dev/null 2>&1; then
  # supabase/tests/run.sh refuses to run as root (initdb requirement) — drop to the postgres user if available.
  run_step "supabase tests" su postgres -c "cd '$(pwd)' && bash supabase/tests/run.sh"
else
  run_step "supabase tests"   bash supabase/tests/run.sh
fi
run_step "agents pytest"    bash -c "cd agents && pytest"

echo "=================== SUMMARY ==================="
overall=0
for i in "${!NAMES[@]}"; do
  printf "%-20s %s\n" "${NAMES[$i]}" "${RESULTS[$i]}"
  [ "${RESULTS[$i]}" = "FAIL" ] && overall=1
done
echo "================================================="
exit $overall
