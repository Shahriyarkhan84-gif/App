# Design system

Zynalive's look is the **glass kit**: frosted cards on a sky or night background, rounded pills and soft gradients. It is our own style. Don't copy other apps' screens.

- **Source of truth in Figma:** file `ZzfRLqjtUyE7KjeeFYnpz7`, page **Kit** (components) and page **App 1** (screens, one section per feature).
- **In code:** tokens in `src/lib/theme.ts`, components in `src/components/ui.tsx`. Screens use these only.

## Tokens (`useTheme()`)

| Group | Tokens | Notes |
|---|---|---|
| Surfaces | `background`, `surface`, `surfaceRaised`, `glassFill`, `glassEdge`, `divider` | Zynalive uses the light "Sunset" preset (owner's pick, Style B of Figma "Full app redesign — 3 styles", 16 Dec 2026: #FFF5F1 cream pages, white cards, #E11D5A coral buttons with white text, a pink-to-orange gradient on banners); live screens keep the dark aurora palette. The older "Night neon" preset (11 Dec 2026) stays available. Home banner: `HomeHero.tsx` uses the theme gradient; event art in `src/lib/eventArt.ts` is still used by the Events page |
| Text | `text`, `textMuted`, `textFaint` | Every text colour meets 4.5:1 contrast on its background |
| Brand | `primary`, `primaryText`, `accent`, `gradient`, `accentGradient`, `sky` | Primary buttons use `gradient` with white or `primaryText` |
| Status | `success`, `warning`, `danger`, `live` | `danger` also drives the `softDanger` button |
| Money | `gold`, `onGold`, `goldSurface`, `goldBorder`, `goldText`, `goldGradient` | Diamonds, VIP, gold actions |
| Spacing | `spacing` 4 · 8 · 12 · 16 · 20 · 24 · 32 · 40 · 48 · 64 | Screen padding 16; card gap 12–16 |
| Radius | `radius` 8 · 12 · 16 · 20 · 24 · 32 · `pill` | Cards 20–24, buttons and tags pill (999), inputs 18, boxes inside cards 14 |
| Type | `display` (Bricolage Grotesque 800), `h1`–`h3`, `bodyLarge` 17, `body` 15, `bodySmall` 13, `caption` 12, `label` 14 bold | DM Sans for everything but the wordmark and display |

Feature gradients used in the Figma kit and their screens:

- **Aurora** `#6B52FF → #338CFF → #1AD1EB`: agency, join and main actions on dark screens.
- **Sunset** `#9947FF → #FF6699`: create-agency and owner highlights.
- **Gold** `goldGradient`: VIP, diamonds, withdraw.

## Components (`@/components/ui`)

| Component | Use |
|---|---|
| `Screen`, `SkyBackground` | Page wrapper with safe areas and background |
| `Card`, `GlassSheen`, `GlassBlur` | Glass surfaces |
| `Text`, `Wordmark` | All text (variants above); brand wordmark |
| `Button` | Variants `primary` (gradient + glow), `secondary` (glass), `gold`, `danger`, `softDanger` (red outline: Reject, Cancel, Suspend), `outline`, `ghost`; sizes `md` 52 pt, `sm` 40 pt; optional leading `icon` |
| `IconButton` | 44 pt round icon action, with an accessibility label |
| `Input` | Label, focus ring, inline `error` |
| `Chip`, `Segmented`, `TextTabs` | Filters and tabs |
| `Row`, `ListRow`, `Sheet` | Layout row, menu row, bottom sheet |
| `Avatar`, `LiveBadge`, `ViewerCount`, `VerifiedTick`, `HostBadge`, `AgencyOwnerBadge`, `RoleBadges`, `Coin`, `Bean` | Identity and money markers |

Other shared pieces: `StateView` (the 7 states), `Motion` (`FadeIn`, `Pop`, `PressScale`), `LegalPage`, `PortalOnWeb`, `LiveLazy` (live parts loaded on demand).

## Rules

- **Mobile first:** design at 390 × 844; content max width 640 (900 for portals); 16 px side padding; no horizontal scroll.
- **Tap targets** at least 44 pt; icon-only buttons need `accessibilityLabel`.
- **One primary action** per screen; secondary actions use `secondary` or `ghost`; destructive ones use `softDanger` and a confirmation.
- **Icons:** Ionicons in code, the kit's `Icon/*` components in Figma. Buttons carry an icon when it helps recognition.
- **Live screens:** glass without blur over video; text on video always sits on a backing.
- **Every new screen** is designed in the Figma kit first (when asked), then built from these components.

## Loading and sign-in pages

Owner's pick D4 · P1 (20 Nov 2026). The loading page is LP5 "Gift sparkle" (21 Nov 2026): navy to teal with floating 3D gifts. The signed-out auth flow (welcome, sign-in, phone, Zynalive ID, sign-up, forgot-password) always renders "Golden Hour" (owner's pick, 23 Dec 2026, Figma "Login + loading options A-C" → Option 2) via `ForceGoldenHour`: a warm cream page, white cards, a coral-to-orange gradient CTA — whatever the rest of the app's own look or dark-mode setting is. Figma: "Loading + login + sign up — 3 options".

**Sign In (`src/app/(auth)/sign-in.tsx`)**, owner's pick Option A of a 3-option Figma round (31 Dec 2026): the email and password fields sit in a single grouped iOS-Settings-style card (one rounded container, a thin separator between the two rows) instead of two separate floating fields. Below the existing Sign in button: an "or" divider, then a full-width black "Continue with Apple" button (white Ionicons `logo-apple` + label, same height/pill radius as Sign in, hidden on Android) — reuses `useSSOSignIn`'s existing `oauth_apple` flow, the same one `welcome.tsx` uses, so there's one Apple-SSO code path app-wide. Sign Up is unchanged (owner's 9 Dec 2026 decision): it redirects straight to `/welcome`, which already has its own Apple pill.
