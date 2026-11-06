import { brand, U } from '@/lib/brand';
import { Bullets, H, LegalPage, P } from '@/components/LegalPage';

// Public URL for the store listings' privacy-policy field: https://zynalive.com/privacy
// Source of truth and reasoning: docs/legal/01-privacy-policy.md (keep both in step).
export default function PrivacyPage() {
  return (
    <LegalPage title="Privacy Policy" updated="4 November 2026">
      <P>This policy explains what {brand.name} (“we”) collects when you use the {brand.name} app and website, why, how long we keep it, who we share it with and your choices. Questions or requests: {brand.supportEmail}.</P>

      <H>What we collect</H>
      <Bullets items={[
        'Account: email address, name and profile photo from sign-up (email, Google or Apple sign-in).',
        'Age check: your birth date, used once to confirm you are 18 or older. Only the result (adult or not) is used anywhere else.',
        `Profile: username, bio, country, language, interests, extra photos, your 8-digit ${brand.name} ID, followers and following, and your privacy settings.`,
        'Content: live video and audio while you broadcast, replays you choose to record, videos you upload, chat messages, direct messages, gifts, reports and support requests.',
        `Purchases and earnings: ${U.spendOne} packages bought, gifts sent and received, SVIP membership status, withdrawal requests and the payout details you enter. Card details are handled by Stripe, Google or Apple; we never see them.`,
        'Host verification: if you apply to host, your name, phone, CNIC number, agency code, photos of your CNIC and a selfie. The photos and full CNIC are sent to our partner Didit to check; we keep your name, phone, agency code, the last 4 CNIC digits, a one-way code of the CNIC (to stop duplicate accounts) and the result, never the photos.',
        'Agencies and resellers: if you apply to run an agency or are listed as a reseller, the agency name, WhatsApp number and city you give.',
        'Device and usage: app version, device model, push-notification token, crash reports and, if you allow it, in-app usage events (screens viewed, rooms joined, gifts sent).',
      ]} />

      <H>Why we use it, and our legal basis</H>
      <Bullets items={[
        `To provide the service you sign up for (contract): sign-in, profiles, live rooms, chat, gifts, ${U.spend}, SVIP, agencies and payouts.`,
        'To keep people safe and meet our legal duties (legal obligation and legitimate interest): age checks, host identity checks, moderation of rooms and chat, fraud and chargeback prevention, and keeping payment records for tax.',
        'To improve the app (consent on the website, legitimate interest in the app with an off switch): usage analytics and crash reports.',
        'Recommendations (legitimate interest): suggesting live rooms you may like from what you watch and follow.',
        'Messages to you: service messages about your account, payments and safety (contract). We do not send marketing emails or promotional pushes without asking first, and you can mute notification types in Settings → Notifications.',
      ]} />
      <P>Some checks are automated, such as AI moderation of chat and the host identity check. A person reviews any decision that bans an account or refuses a host, and you can ask for a review through Support.</P>

      <H>Who we share it with</H>
      <P>We do not sell your data. We share it only with providers that process it for us under contract: Clerk (sign-in), Supabase (database and storage), LiveKit (live video), Stripe (card payments and SVIP), Google Play and Apple (store purchases and notifications), Didit (identity verification), Anthropic (AI moderation, translation, coaching summaries and support replies), PostHog (analytics), Sentry (crash reports), Resend (email), Upstash (rate limiting), Pinecone (search of live room titles and host names), Expo (app updates and push delivery) and Vercel (website hosting). We share data with authorities only when the law requires it.</P>

      <H>What others can see</H>
      <P>Your name, username, photo, bio, {brand.name} ID, badges, follower counts, live streams, public videos and live-chat messages are visible to other users. Your agency sees your live stats and earnings if you join one. Direct messages are visible only to you and the recipient, and to moderators when reported.</P>

      <H>International transfers</H>
      <P>Our providers store and process data outside Pakistan, mainly in the United States and the European Union. We rely on their standard contractual protections (such as the EU Standard Contractual Clauses) for these transfers.</P>

      <H>How long we keep it</H>
      <Bullets items={[
        'Account, profile, follows and messages: while your account is open. Deleted at once when you delete your account.',
        'Live video: not stored unless the host records a replay; replays and uploads stay until the host or a moderator removes them, or the account is deleted.',
        'Host verification results: while you host, and deleted with your account.',
        'Payments, gifts, earnings and withdrawals: 6 years, as tax and anti-fraud laws require, linked to an anonymous “Deleted user” after deletion.',
        'Security and rate-limit records: up to 2 days; audit records of admin actions: 6 years.',
        'Analytics events and crash reports: kept by PostHog and Sentry for up to 1 year.',
      ]} />

      <H>Cookies and similar storage</H>
      <P>The website uses essential cookies to keep you signed in. Analytics on the website runs only after you tap Accept in the cookie banner. In the app, you can turn usage analytics off in Settings → Privacy.</P>

      <H>How we protect it</H>
      <P>Data is encrypted in transit and at rest by our providers. Database rules let each person read only their own private data, money and roles can only change through checked server functions, and secret keys never leave our servers. If a breach puts your data at risk, we will tell you and the authorities as the law requires.</P>

      <H>Your rights</H>
      <P>You can access, correct, download or delete your data, object to or restrict some processing, withdraw consent (for example to analytics) at any time, and complain to your data protection authority. Delete your account in Me → Settings → Delete account (or see /account-deletion); for anything else, contact {brand.supportEmail}. We answer within 30 days.</P>

      <H>Children</H>
      <P>{brand.name} is only for people 18 or older. We check age at sign-up and close accounts we find belong to someone younger.</P>

      <H>Changes</H>
      <P>We will post updates here and tell you in the app about important changes.</P>
    </LegalPage>
  );
}
