# 04 · Cookie consent

**Status: ✅ Built 4 Nov 2026.**

| Storage | Purpose | Consent |
|---|---|---|
| Clerk session cookies / storage | Keep you signed in | Strictly necessary: no consent |
| `zl-signed-in`, app caches, beauty settings (localStorage / AsyncStorage) | Remember app state on the device | Necessary / functional |
| PostHog (local storage, events) | Usage analytics | **Consent** |
| Sentry | Crash reports, no personal data | Legitimate interest (security) |

How it works (`src/lib/consent.ts`):
- **Website:** analytics is off by default. The cookie banner was removed (owner, 21 Nov 2026), so it stays off unless a signed-in visitor turns on **Usage analytics** in Settings → Privacy. Only strictly necessary storage (sign-in) is used without asking, which needs no banner. The choice is stored on the device and re-applied after sign-out.
- **Phone app:** analytics on by default with an off switch in Settings → Privacy → **Usage analytics** (opt-out, fine outside the EU; if you serve the EU, switch the app default to off too: `ANALYTICS_DEFAULT_ON`).
- Tested: `src/lib/__tests__/consent.test.ts`.

Owner actions: in PostHog set data retention to 12 months and turn off session recording; in Sentry keep "Prevent storing of IP addresses" on and set retention to 90 days.
