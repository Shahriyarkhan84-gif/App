# 01 · Privacy policy

**Status: ✅** Published at `/privacy` (`src/app/privacy.tsx`), linked from sign-up, Settings and the store listings. Rewritten 4 Nov 2026.

## What it now covers
- Every category of data the code collects: account, birth date (age check), profile, interests and photos, content (live, replays, uploads, chat, DMs, reports, support), purchases and SVIP, host verification (Didit; photos never stored; CNIC last 4 and a one-way hash), agency/reseller WhatsApp and city, device, push token, crash reports and analytics.
- Purpose and legal basis for each (see 05), automated decisions and human review.
- All processors (see 10), international transfers, retention periods (see 08), cookies (see 04), security (see 11), rights and a 30-day response, children (18+ only).

## Data map (source of truth for the policy)
| Data | Where | Why |
|---|---|---|
| Email, name, photo | Clerk, `profiles` | Sign-in, profile |
| Birth date | `private.birthdates` (no client access) | 18+ check; only `profiles.age_check` is used |
| Chat, DMs | `messages`, `direct_messages` | Service, moderation |
| Payments | `payments`, ledgers (Stripe/stores hold card data) | Purchases, tax, fraud |
| Host ID check | `host_applications` (no photos), Didit | Verify earners |
| Agency/reseller contact | `agency_requests`, `resellers` | Run agencies and resellers |
| Push token | `push_tokens` | Notifications |
| Usage events | PostHog (consent) | Improve the app |
| Crashes | Sentry (`sendDefaultPii: false`) | Fix bugs |

## Owner actions
- Add the legal entity name, registered address and (if GDPR applies) an EU representative to the policy.
- Keep this table and the page in step whenever a feature collects new data.
