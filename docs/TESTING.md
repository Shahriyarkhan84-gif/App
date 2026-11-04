# Testing

Everything below runs in CI (`.github/workflows/ci.yml`) on every push. A change is done only when all of it passes (AGENTS.md "Definition of done").

| Layer | Command | What it covers |
|---|---|---|
| Duplicate packages | `npm run check:duplicates` | React, Expo and other native modules are installed only once |
| Types | `npm run typecheck` | `tsc --noEmit` over the app |
| Lint | `npm run lint` | `expo lint` (eslint-config-expo, React hooks rules) |
| App unit tests | `npm test` | Jest (`jest-expo`), `src/**/__tests__/*.test.ts(x)`: auth steps, hooks, money formatting, subdomains, analytics consent… |
| Web build | `npm run build:web` | Expo web export + website pages (`scripts/web-landing.mjs`); catches bundling errors |
| Database | `bash supabase/tests/run.sh` (as a non-root user) | Throwaway Postgres; applies `00_supabase_stub.sql` and every migration, then runs the SQL tests |
| Edge Functions | `cd supabase/functions && deno check --no-lock */index.ts && deno test --no-lock --allow-read _shared/` | Types and shared helpers |
| AI worker | `cd agents && pytest -q` | Graphs, budget, media and search sync |
| Load (manual) | `supabase/tests/load/run.sh` | pgbench scripts for joins, chat, gifts, rankings, feed (see LOAD_TEST.md) |

## Database tests

Files run in order. Each creates a `tests` schema with `tests.ok(condition, message)` and `tests.fails(sql, like, message)` and drops it at the end.

- `10_must_pass.sql`: money, roles, RLS and every authorization rule. **Every schema change that touches money or authorization adds a case here** (AGENTS.md).
- `20_…97_…`: one file per area (host verification, account deletion, host applications, contributions, sign-up country, PK battles, media, subtitles, regions/events, party rooms).

Patterns:

```sql
-- act as a signed-in user
select set_config('request.jwt.claims', '{"sub":"alice"}', false);
set role authenticated;
select tests.fails($$update public.wallets set coin_balance = 1e9$$, '%permission denied%', 'clients cannot change balances');
reset role;
-- act as the server (Edge Functions)
set role service_role;
select tests.ok((public.internal_delete_account('del_a') ->> 'deleted')::boolean, 'account deleted');
reset role;
```

In the Claude cloud container run it as the `postgres` user from a world-readable copy:

```bash
D=/tmp/zl-dbtest; rm -rf "${D:?}/supabase"; cp -r supabase $D/ && chmod -R a+rX $D && su postgres -s /bin/bash -c "cd /tmp && bash $D/supabase/tests/run.sh"
```

## What to test for a change

- **Money, roles, moderation:** a `10_must_pass.sql` case for the allowed path and for each refusal (wrong user, wrong role, direct table write).
- **New table:** RLS on; a test that another user cannot read private rows and that clients cannot write.
- **Personal data:** add the table to `internal_delete_account()` and a check in `30_account_deletion.sql`.
- **App logic:** a Jest test for pure helpers (formatting, parsing, decisions). Screens are checked by typecheck, lint, the web build and a manual run.
- **Before release:** sign in, buy diamonds (Stripe test card), send a gift, go live, join a live, withdraw (test mode), delete a test account. Then publish an EAS update to the preview channel and repeat on a phone.

## Licences

After adding or updating packages run `npm run licences` and commit `src/lib/licences.json` (the in-app licences list).

## Manual checks no test covers

Live video quality, push delivery, store purchases (Play/App Store sandbox), Didit verification and email delivery need a real device and the providers' test modes.
