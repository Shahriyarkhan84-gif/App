# Code style

Rules for anyone (people or AI agents) changing Zynalive. AGENTS.md has the project rules; this is how the code should look.

## General

- **Smallest safe change.** Find the code that does the job, change it, keep behaviour. No rewrites for one feature.
- **Never duplicate.** Search before adding a component, hook, table, RPC, Edge Function or doc. Reuse or extend.
- **TypeScript strict.** No `any`; narrow `unknown`. Types for rows live next to the screen or in `src/lib/types.ts` when shared.
- **Comments say why, not what.** One short line above a block, or a `/** … */` line above an exported component or function saying what it is for. Mention the Figma frame when a screen follows one.
- **Plain words in the UI.** Short sentences, sentence case, no jargon ("diamonds", not "coins" in copy; `U.spend` / `U.earn` from `@/lib/brand`).
- **Formatting:** 2 spaces, single quotes, semicolons, trailing commas; lines up to ~160 characters. `npm run lint` must be clean (warnings too).

## App (Expo Router, React Native)

- Routes in `src/app/`, everything else in `src/components/`, `src/lib/`. `_layout.tsx` files define navigators.
- Import `Link`, `router`, `useLocalSearchParams` from `expo-router`.
- Use the design-system pieces from `@/components/ui` (`Screen`, `Card`, `Button`, `Input`, `Text`, `Row`, `Chip`, `Sheet`) and tokens from `useTheme()`. No hard-coded colours except brand gradients documented in DESIGN_SYSTEM.md.
- **Every screen handles 7 states** with `StateView` / `resolveState`: loading, success, error, empty, offline, permission, disabled.
- Data: `useAsync` / `useFocusedAsync` from `@/lib/hooks`; server calls through `rpc()` / `invokeFn()` in `@/lib/api`; errors shown with `friendlyError()` (codes mapped in `src/lib/errors.ts`, no duplicate keys).
- Alerts and confirmations via `@/lib/alert` (works on web too), not `react-native`'s `Alert`.
- No ref reads during render (React lint): use state or responder props.
- Heavy libraries load on demand: LiveKit only through `@/components/LiveLazy`; nothing heavy imported from `_layout.tsx`.
- Platform files: `Foo.tsx` (native) + `Foo.web.tsx`, shared props in `Foo.types.ts`.
- Packages only with `npx expo install`.

## Database (Supabase / Postgres)

- One migration per change: `supabase/migrations/YYYYMMDDHHMMSS_name.sql`, idempotent (`if not exists`, `create or replace`).
- RLS on every table. Clients read through policies; writes to money, roles and moderation only through `security definer` functions with `set search_path = ''`.
- Functions raise short snake_case codes (`raise exception 'not_a_host'`), mapped to copy in `errors.ts`.
- `internal_*` functions are granted to `service_role` only; `private.*` is never exposed.
- Privileged actions call `private.audit(...)`.
- Tests in `supabase/tests/` (see TESTING.md).

## Edge Functions (Deno)

- One folder per function, shared code in `_shared/` (`handler`, `requireUser`, `rateLimit`, `json`, `HttpError`).
- Verify the caller (`requireUser`) or the provider signature (webhooks). Rate-limit anything a user can call.
- Secrets only from `Deno.env`; never returned or logged.

## Commits and docs

- Update `docs/` in the same change (CHANGELOG plus the doc for the area).
- Commit messages: a short summary line, a blank line, then why. No model names in commits.
