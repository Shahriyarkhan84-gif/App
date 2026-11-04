import { brand, U } from '@/lib/brand';
import { Bullets, H, LegalPage, P } from '@/components/LegalPage';

// Public URL for the store listings and sign-up screens: https://zynalive.com/terms
// Source of truth and reasoning: docs/legal/02-terms-and-conditions.md (keep both in step).
export default function TermsPage() {
  return (
    <LegalPage title="Terms of Service" updated="4 November 2026">
      <P>These terms are an agreement between you and {brand.name} (“we”) for using the {brand.name} app and website. By creating an account you agree to them and to our Privacy Policy. Contact: {brand.supportEmail}.</P>

      <H>Who can use {brand.name}</H>
      <Bullets items={[
        'You must be 18 or older.',
        'One account per person. Keep your sign-in details private; you are responsible for activity on your account.',
        'Hosts must pass identity verification (CNIC and face check) before withdrawing earnings, getting the Host badge or joining an agency. We may also require it before going live.',
      ]} />

      <H>Community guidelines</H>
      <P>To keep {brand.name} safe, you must not:</P>
      <Bullets items={[
        'Show or share nudity, sexual content, or anything involving minors.',
        'Harass, threaten, bully or spread hate against anyone.',
        'Show violence, self-harm, weapons, drugs or illegal activity.',
        'Scam, spam, impersonate others, or ask users to pay outside the app (except official resellers listed in the app).',
        'Share other people’s private information without permission, or stream content you don’t have the rights to.',
      ]} />
      <P>We use automated and human moderation. Breaking these rules can lead to warnings, muted chat, removal from rooms, suspension or a permanent ban. Report anything unsafe from the room, profile or chat menu. You can ask Support to review a decision.</P>

      <H>{U.Spend} and gifts</H>
      <Bullets items={[
        `Prices are shown in your local currency before you pay, including any tax the store or card provider adds.`,
        `${U.Spend} are a virtual item for sending gifts and buying items in the app. They have no cash value, cannot be transferred between accounts (except by official resellers and agencies through the app) and are not refundable, except where the law requires.`,
        'Gifts are final once sent.',
        `Purchases that are reversed or charged back remove the ${U.spend} and can lead to account restrictions.`,
      ]} />

      <H>SVIP membership (subscription)</H>
      <Bullets items={[
        'SVIP is a monthly subscription. The price for each tier is shown on the SVIP screen before you pay.',
        'It renews automatically every month and charges the same card until you cancel.',
        'Cancel any time in SVIP → Manage SVIP. You keep SVIP until the end of the month you already paid for; we do not refund part-months, except where the law requires.',
        'If we change the price, we will tell you at least 30 days before it applies to your next renewal, and you can cancel before then.',
        'One membership per person. Buying with extra accounts to get more perks can lead to a ban without refund.',
      ]} />

      <H>Host earnings</H>
      <Bullets items={[
        `Hosts earn ${U.earn} from gifts. ${U.Earn} can be withdrawn at the rate and minimum shown in the app, after verification.`,
        'Recent earnings are held for a short period before they can be withdrawn, to protect against payment disputes.',
        'We review withdrawals and may hold or cancel earnings from fraud, abuse or rule-breaking.',
        'Hosts are responsible for their own taxes.',
      ]} />

      <H>Agencies and resellers</H>
      <Bullets items={[
        'Agencies are approved by us. An agency owner must be 18 or older and identity-verified, and is responsible for how they recruit and treat their hosts.',
        'An agency’s commission is paid by the platform, never taken from a host’s share. Agencies must not charge hosts to join.',
        'Resellers sell diamonds to buyers outside the app and send them through the app. Payments between a buyer and a reseller are between them; only pay resellers listed in the app.',
        'We can suspend an agency or reseller that breaks these terms.',
      ]} />

      <H>Your content</H>
      <P>You own what you stream and post. You give {brand.name} a non-exclusive licence to host, show and distribute it in the app so the service can work (for example, replays and highlights), which ends when you delete it or your account, except for copies others already shared or that we must keep by law.</P>

      <H>Our app</H>
      <P>The {brand.name} app, name, logo, designs and code belong to us. You may not copy, sell or reverse-engineer them, except where the law allows.</P>

      <H>Ending your account</H>
      <P>You can stop using {brand.name} and delete your account at any time. We may suspend or close accounts that break these terms. Withdrawals you are owed are settled before deletion.</P>

      <H>Disclaimer and liability</H>
      <P>{brand.name} is provided “as is”. We work to keep it running and safe but cannot promise it will always be available or error-free. To the extent the law allows, we are not liable for indirect losses. Nothing in these terms limits rights you have under consumer law.</P>

      <H>Law and disputes</H>
      <P>These terms are governed by the laws of Pakistan. Please contact Support first; we try to resolve problems within 30 days. If you live elsewhere, you keep any mandatory consumer protections of your country.</P>

      <H>Changes</H>
      <P>We will post updates here and tell you in the app about important changes. Continuing to use {brand.name} after a change means you accept it.</P>
    </LegalPage>
  );
}
