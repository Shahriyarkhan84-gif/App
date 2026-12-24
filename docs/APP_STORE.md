# App Store release (iOS)

Release path: EAS workflow `.eas/workflows/release-ios.yml` builds the `production` profile and uploads to TestFlight.
Guideline review and open risks: `docs/APPLE_POLICY.md`.

## One-time setup (owner)

1. Apple Developer Program membership (paid yearly).
2. App Store Connect: accept the Paid Apps agreement and add bank and tax details (needed for in-app purchase).
3. App Store Connect: create the app with bundle id `com.zynalive.app`.
4. Create consumable in-app purchases whose product ids match every active `coin_packages.store_product_id`
   (Pakistan packs: `zynalive_diamonds_100`, `_400`, `_1000`, `_10000`; check the table for other regions).
   A pack with no product is hidden in the iPhone app.
5. Store secrets, `iap-verify`, `store-notifications`: see `docs/REMAINING_WORK.md` "Store review".
6. expo.dev → project zynalive → Credentials → iOS: add the distribution certificate, provisioning profile,
   push key and an App Store Connect API key.
7. Done: the app's Apple ID is set in `eas.json` (`submit.production.ios.ascAppId`).
8. expo.dev → Environment variables (production): the `EXPO_PUBLIC_*` values, with a Clerk **production** key
   (`pk_live`), not `pk_test`.

## Each release

1. Run the workflow "Release iOS to TestFlight".
2. Test on an iPhone from TestFlight: launch, sign in (email, Google, Apple), go live, join a room,
   party room, buy a pack with a sandbox account, report, block, delete account.
3. In App Store Connect, select the build and submit for review.

## Listing draft

| Field | Text |
|---|---|
| Name | Zynalive (check availability) |
| Subtitle | Go live and make friends |
| Category | Social Networking |
| Keywords | live,stream,party,voice,video,chat,gifts,pk,host,friends |
| Description | Go live, join voice and video party rooms, chat in real time and support the hosts you love with virtual gifts. PK battles, rankings and events. Report and block tools help keep rooms safe. For adults 18 and over. |
| Support URL | https://zynalive.com |
| Privacy policy URL | https://zynalive.com/privacy |

## Review notes to send Apple

- A working demo account (email and password) that needs no SMS or ID check, with some diamonds.
- How to open a live room (keep at least one live during review), report, block and delete the account.
- The app is 18+. On iPhone the X·Y·Z game uses free points that cannot be bought or withdrawn.

## Still needed

- Age rating questionnaire, including user-generated content and social media answers.
- App Privacy answers matching `src/app/privacy.tsx`.
- iPhone **and iPad** screenshots (`ios.supportsTablet` is on), showing only what the iPhone app really does.
