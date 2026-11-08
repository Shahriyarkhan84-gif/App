This is an Expo/React Native mobile application. Prioritize mobile-first patterns, performance, and cross-platform compatibility.

## Expo has changed — do not trust your training data

Expo ships breaking changes every SDK release. APIs you remember are likely renamed, moved, or removed. Before writing any code that touches an Expo, EAS, or React Native API:

1. Read the major version of the `expo` package in `package.json`.
2. Fetch the matching versioned docs: `https://docs.expo.dev/versions/v<major>.0.0/`
3. For anything else, fetch https://docs.expo.dev/llms.txt — an index of all Expo docs with corrections to common LLM misconceptions. Follow its links to the specific page you need; never answer from memory.

## Commands

Use `bunx` instead of `npx` if the project uses bun (`bun.lock` present).

```bash
npx expo install <package>  # ALWAYS use instead of npm/yarn/pnpm/bun add — resolves SDK-compatible versions
npx expo start              # start the dev server
npx expo lint               # lint
npx tsc --noEmit            # typecheck
npx expo-doctor             # diagnose dependency and config issues
npx expo install --fix      # fix incompatible package versions
```

Run lint and typecheck before declaring any task done.

## Navigation & Routing

- Use **Expo Router** for all navigation. Routes live in `src/app/` — every file there is a screen, `_layout.tsx` files define navigators. Keep non-route code (components, hooks, utils) outside `src/app/`.
- Import `Link`, `router`, and `useLocalSearchParams` from `expo-router`.
- Docs: https://docs.expo.dev/router/introduction.md

## Building with EAS

Use EAS to build, sign, and submit the app in the cloud (`eas build`, `eas submit`) and to ship over-the-air updates (`eas update`) — no local Xcode or Android Studio required. Run EAS CLI as `bunx eas-cli <command>` in Bun projects, or `npx eas-cli@latest <command>` otherwise; substitute that for bare `eas` in docs examples.
Docs: https://docs.expo.dev/eas/index.md

## Rules

- If `ios/` and `android/` directories do not exist, they are generated (Continuous Native Generation). Never create or edit them by hand — configure native behavior in `app.json` and config plugins.
- Expo Go only includes its bundled native modules. After adding a library with native code, the app needs a development build: `npx expo run:ios|android` locally, or `eas build --profile development`.
- Prefer recommended Expo modules over third-party libraries, and check your available skills before adding dependencies. Docs: https://docs.expo.dev/versions/latest/index.md

## Zynalive project rules

Read `docs/ARCHITECTURE.md` first. Status of every product: `docs/REMAINING_WORK.md`. Role agents (engineers and advisors): `docs/TEAM.md`, defined in `.claude/agents/`.

- **Never duplicate what exists.** Before adding a package, component, hook, screen, table, RPC, Edge Function or doc, search for one that already does the job and reuse or extend it. Add packages only with `npx expo install` (never a second version of one already installed); if a library brings its own copy, point it at the app's copy with `overrides` in `package.json`. `npm run check:duplicates` (in CI) fails when React, an Expo or another native module is installed twice.
- **Load a page only when it's opened.** Every route is its own chunk (`asyncRoutes` on web in `app.json`). Heavy libraries used by a few screens are imported on demand, never from `_layout.tsx` or shared components: LiveKit only through `@/components/LiveLazy` (never import `LiveStage`, `PartyStage`, `HostControls`, `HostToolsSheet` or `FaceCheck` directly from a route).
- **Design choices belong to the owner.** For every new screen, feature or redesign: make **three options** in Figma, show them side by side, and let the owner pick. Don't recommend one, don't pick one yourself, and don't build until the owner has chosen.
- **Find bugs before users do.** Every day, and whenever you finish a change, look for problems before anyone reports them, and tell the owner first, in plain words: what breaks, who it hits, and the fix. Check:
  - Supabase logs (last 24 h): API calls failing with 4xx/5xx, database errors, Edge Function failures.
  - Live database vs `supabase/migrations/`: any migration the app needs that was never applied.
  - Vercel: failed deployments and runtime errors on the website.
  - GitHub Actions: failed APK or CI runs.
  - The app itself: typecheck, lint, tests, web build.

  **Fix automatically** (owner, 8 Nov 2026), without asking: code bugs, failed CI/APK runs, and missing migrations that already exist in `supabase/migrations/`; then tell the owner what was fixed. Only prices, payout rates, balances, roles, other people's data, deleting data and redesigns wait for the owner. A scheduled check runs every 6 hours. If nothing is wrong, say so in one line.
- **Smallest safe change.** Don't rebuild for one feature: locate the relevant code, change it, keep existing behaviour.
- **Never trust the client** for roles, balances, prices or payment success. Money, roles and moderation go through `security definer` RPCs; clients get no write grants on those tables. Coins are credited only by `internal_credit_payment()` with data Stripe itself returned to the server (the verified webhook, or `payments-reconcile` asking Stripe directly).
- **Every schema change** gets RLS policies and, for money or authorization, a case in `supabase/tests/10_must_pass.sql`.
- **Secrets stay server-side.** Only `EXPO_PUBLIC_*` values reach the app; `LIVEKIT_API_SECRET` never does.
- **AI proposes, owners approve.** Agents may hide content or warn automatically; anything heavier becomes an `ai_actions` proposal.
- **Every screen handles 7 states**: loading · success · error · empty · offline · permission · disabled (`src/components/StateView.tsx`).
- **Update `docs/` in the same change** (architecture, database, API, economy, security, environment, changelog).
- **Definition of done:** `npm run check:duplicates`, `npm run typecheck`, `npm run lint`, `npm test`, `npm run build:web`, `bash supabase/tests/run.sh`, and the agent tests (`cd agents && pytest`) all pass.
