---
name: release-review
description: Review a Zynalive change before release — summarize the diff, flag sensitive
  areas (money, roles, balances, prices, user data), scan for leaked secrets, and run
  AGENTS.md's full "Definition of done" checklist. Use before opening a PR, before a release,
  or before deploying. Report-only: never auto-fixes code, never modifies prices, payouts,
  balances, roles, or user data, and never deploys, pushes, or commits on its own.
allowed-tools: Bash, Read, Grep, Glob
metadata:
  author: zynalive
---

# Release review

Run this before opening a PR, cutting a release, or deploying Zynalive. It only reviews
and reports — it never changes app code, data, prices, payouts, balances, or roles on its
own, and it never deploys, pushes, or commits. Any fix it surfaces needs a separate,
explicit step (and, per AGENTS.md, explicit owner approval before any deploy).

## When to use this

- Before opening a pull request.
- Before cutting a release or tagging a build.
- Before running `eas build`/`eas submit` or any production deploy.
- Whenever asked to "review this before shipping" / "check this is safe to release".

## Steps

Run all three in order. Each is independent and safe to re-run.

### 1. Review the diff

```bash
bash .claude/skills/release-review/scripts/diff_review.sh [base-ref]
```

`base-ref` defaults to `origin/main` (falls back to `HEAD~20` if that ref doesn't exist
locally). This prints:

- A file-level diff summary (committed + working-tree changes).
- **Sensitive-path flags**: any changed file whose path or content suggests payouts,
  withdrawals, wallets, balances, prices, coins, gifts, roles, permissions, admin, RLS/
  policies, or auth — these need a human to confirm nothing unintended moved (per
  AGENTS.md: "Never trust the client for roles, balances, prices or payment success").
- **Migrations without an adjacent test**: flags a `supabase/migrations/*` change in the
  same diff with no `supabase/tests/*` file also touched — AGENTS.md requires RLS +
  tests for every schema change, especially money/authorization.
- **Large deletions** and a **duplicated-pattern heuristic** (the same function name
  added/changed in more than one file) — both are read-only signals to look at more
  closely, not hard failures.

Read the output yourself and decide whether each flag is expected or a real problem.
This script never blocks anything by itself.

### 2. Check for secrets

```bash
bash .claude/skills/release-review/scripts/secrets_scan.sh [base-ref]
```

Scans the diff (not just committed history — also uncommitted working-tree changes) for:

- Stripe/Clerk/webhook/AWS-shaped secret patterns (`sk_live_`, `sk_test_…`, `whsec_…`,
  `AKIA…`, `CLERK_SECRET_KEY=`, `LIVEKIT_API_SECRET=`, `SUPABASE_SERVICE_ROLE…=`, PEM
  private-key headers, a `service_role` JWT-shaped string).
- Any new `EXPO_PUBLIC_*` variable whose name looks secret-shaped (contains `SECRET`,
  `PRIVATE`, `SERVICE_ROLE`, or `KEY_ID`) — anything with that prefix ships inside the
  app, so a genuinely secret value there is a real leak.
- Whether `.gitignore` still covers `.env*`, `*.pem`, `*.key`, `*.p12`, `*.jks`,
  `*service-account*.json`.
- Whether any of those file shapes were newly added to git tracking in this diff.

**Never print a matched value.** The script itself only ever prints the file name, line
context, and pattern that matched — never the secret text. If you are asked to inspect a
flagged line yourself, report only that a value was found and where, never the value.
If a real leak is found: tell the owner to **rotate the key first**, then clean history —
never the reverse.

Exit code 1 means something was flagged for manual review; exit code 0 means clean.

### 3. Run all checks

```bash
bash .claude/skills/release-review/scripts/run_checks.sh
```

Runs AGENTS.md's Definition of Done, in this exact order, and prints a pass/fail summary:

1. `npm run check:duplicates`
2. `npm run typecheck`
3. `npm run lint`
4. `npm test`
5. `npm run build:web`
6. `bash supabase/tests/run.sh`
7. `cd agents && pytest`

It does not stop at the first failure — it runs every step and reports all results, so a
single broken step doesn't hide problems in the rest. A non-zero overall exit means at
least one step failed; look at that step's own output above the summary table to see why.

## After running

Summarize for the person who asked for the review:
- What changed (from step 1).
- Any sensitive-area or missing-test flags, and whether each is expected.
- Any secret-shaped match (from step 2) — file/line only, never the value — with a
  rotate-first-then-clean-history instruction if it's real.
- Pass/fail for every Definition-of-Done check (from step 3).

Then stop. Do not commit, push, deploy, or "fix" anything this skill found — report it and
let the person decide, and do not deploy without their explicit OK, per AGENTS.md.
