import { createContext, useContext } from 'react';
import { useColorScheme, useWindowDimensions } from 'react-native';

import { brand, type Brand, type ThemePreset } from './brand';
import { usePreference } from './preferences';

// Design tokens. Colours come from the brand's theme preset (brands/<id>/brand.json); red LIVE
// tags and gold coins are shared by every brand. No preset uses pink.
// Chunky Bricolage Grotesque for big headings and the wordmark, DM Sans for everything else.
/**
 * All app text is drawn at this size (owner, 13 Nov: "the app looks very zoomed"). Phone settings for
 * bigger text still apply on top.
 */
export const UI_SCALE = 0.88;

export const spacing = { 4: 4, 8: 8, 12: 12, 16: 16, 20: 20, 24: 24, 32: 32, 40: 40, 48: 48, 64: 64 } as const;
export const radius = { 8: 8, 12: 12, 16: 16, 20: 20, 24: 24, 32: 32, pill: 999 } as const;

/**
 * Width breakpoints (dp), so layout adapts across compact phones (iPhone SE,
 * small Android) through extra-large ones (Pro Max, foldables unfolded) —
 * never hard-coded against one device size. Ranges match the design lock.
 */
export type Breakpoint = 'compact' | 'standard' | 'large' | 'xlarge';
export function breakpointFor(width: number): Breakpoint {
  if (width < 360) return 'compact';
  if (width < 400) return 'standard';
  if (width < 480) return 'large';
  return 'xlarge';
}
/** Current width breakpoint, from live window width (rotation/foldable-safe). */
export function useBreakpoint(): Breakpoint {
  const { width } = useWindowDimensions();
  return breakpointFor(width);
}
/** Screen-edge horizontal padding per breakpoint — never lets content touch the edge, never over-pads a small phone. */
const H_PADDING: Record<Breakpoint, number> = { compact: spacing[12], standard: spacing[16], large: spacing[16], xlarge: spacing[24] };
export function useHPadding(): number {
  return H_PADDING[useBreakpoint()];
}

/** Font family names registered in the root layout (`useFonts`). */
export const fonts = {
  /** The brand face: the wordmark and the two biggest heading sizes (display, h1). */
  brand: 'BricolageGrotesque_800ExtraBold',
  display: 'DMSans_700Bold',
  regular: 'DMSans_400Regular',
  medium: 'DMSans_500Medium',
  bold: 'DMSans_700Bold',
} as const;

export const type = {
  display: { fontSize: 32, lineHeight: 38, fontWeight: '800', fontFamily: fonts.brand, letterSpacing: -0.5 },
  h1: { fontSize: 24, lineHeight: 30, fontWeight: '800', fontFamily: fonts.brand, letterSpacing: -0.3 },
  h2: { fontSize: 20, lineHeight: 26, fontWeight: '700', fontFamily: fonts.display, letterSpacing: -0.3 },
  h3: { fontSize: 17, lineHeight: 23, fontWeight: '700' },
  bodyLarge: { fontSize: 17, lineHeight: 24, fontWeight: '400' },
  body: { fontSize: 15, lineHeight: 21, fontWeight: '400' },
  bodySmall: { fontSize: 13, lineHeight: 18, fontWeight: '400' },
  caption: { fontSize: 12, lineHeight: 16, fontWeight: '500' },
  label: { fontSize: 14, lineHeight: 18, fontWeight: '700' },
} as const;

export type TypeVariant = keyof typeof type;

/** Maps a numeric/keyword weight to the loaded DM Sans face. */
export function bodyFont(weight?: string | number | null) {
  const w = weight === 'bold' ? 700 : Number(weight ?? 400) || 400;
  return w >= 600 ? fonts.bold : w >= 500 ? fonts.medium : fonts.regular;
}

// Glass & sky (the default preset): a soft sky-blue background, frosted white cards, dark navy
// text and deep-blue pill buttons. Live video screens use the night version: deep navy, with light
// sky-blue actions and near-black text on them. Every text colour meets 4.5:1 on its background;
// white on the button gradient is 5:1 or better across the whole blend.
type Gradient = readonly [string, string, string];
const dark = {
  background: '#061826',
  surface: '#0C2338',
  surfaceRaised: '#12304A',
  border: '#1E4566',
  divider: '#0F2A40',
  tabBar: '#071B2B',
  text: '#FFFFFF',
  textMuted: '#B9CCDD',
  textFaint: '#89A3BA',
  primary: '#7DD3FC',
  primaryText: '#04121F',
  accent: '#67E8F9',
  live: '#E11D48',
  gold: '#FFC24B',
  onGold: '#2A1A00',
  goldSurface: '#241C0C',
  goldBorder: '#4A3A18',
  goldText: '#FFE3A3',
  violet: '#7DD3FC',
  violetSurface: '#0C2A44',
  violetBorder: '#1E4D70',
  violetText: '#D6F0FF',
  success: '#34C789',
  warning: '#FFC24B',
  danger: '#FF5A61',
  overlay: 'rgba(0,0,0,0.7)',
  gradient: ['#38BDF8', '#5CC8FA', '#7DD3FC'] as Gradient,
  glow: 'rgba(125,211,252,0.35)',
  /** Screen background, top to bottom. */
  sky: ['#0C4A6E', '#082F49', '#061826'] as Gradient,
  /** Edge of a frosted card. */
  glassBorder: '#1E4566',
  /** Glass kit (Figma "App glass kit"): frosted fill, top-down sheen and bright hairline edge. */
  glassFill: 'rgba(255,255,255,0.06)',
  glassSheen: ['rgba(255,255,255,0.14)', 'rgba(255,255,255,0.03)', 'rgba(255,255,255,0)'] as Gradient,
  glassEdge: 'rgba(255,255,255,0.16)',
  /** Selected chips, tabs and toggles. */
  accentGradient: ['#38BDF8', '#5CC8FA', '#7DD3FC'] as Gradient,
  goldGradient: ['#FFD877', '#FFC24B', '#F5A524'] as Gradient,
  dangerGradient: ['#F43F5E', '#E11D48', '#BE123C'] as Gradient,
  /** Aurora glows over the screen background (top-left, right, bottom); null on presets without them. */
  aurora: null as Gradient | null,
};

// `surface` is frosted white over the sky; `surfaceRaised` is solid white (inputs, sheets).
// The "violet" names are kept for the brand-tint family so existing screens don't change.
const light: typeof dark = {
  background: '#E6F4FD',
  surface: 'rgba(255,255,255,0.72)',
  surfaceRaised: '#FFFFFF',
  border: '#CFE6F5',
  divider: '#DCEEF9',
  tabBar: '#FFFFFF',
  text: '#0C2340',
  textMuted: '#3B5573',
  textFaint: '#48627E',
  primary: '#0369A1',
  primaryText: '#FFFFFF',
  accent: '#0E7490',
  live: '#E11D48',
  gold: '#FFC24B',
  onGold: '#2A1A00',
  goldSurface: '#FFF5DD',
  goldBorder: '#F2D58E',
  goldText: '#8A5A00',
  violet: '#0369A1',
  violetSurface: '#F0F9FF',
  violetBorder: '#BAE6FD',
  violetText: '#075985',
  success: '#16875A',
  warning: '#9A6200',
  danger: '#C8323A',
  overlay: 'rgba(12,35,64,0.45)',
  gradient: ['#075985', '#0369A1', '#0279BB'] as Gradient,
  glow: 'rgba(3,105,161,0.28)',
  sky: ['#BAE6FD', '#E0F2FE', '#F0F9FF'] as Gradient,
  glassBorder: 'rgba(255,255,255,0.9)',
  glassFill: 'rgba(255,255,255,0.58)',
  glassSheen: ['rgba(255,255,255,0.65)', 'rgba(255,255,255,0.08)', 'rgba(224,242,254,0.12)'] as Gradient,
  glassEdge: 'rgba(255,255,255,0.95)',
  accentGradient: ['#075985', '#0369A1', '#0EA5E9'] as Gradient,
  goldGradient: ['#FFD877', '#FFC24B', '#F5A524'] as Gradient,
  dangerGradient: ['#F43F5E', '#E11D48', '#BE123C'] as Gradient,
  aurora: null,
};

export type Palette = typeof dark;

// Midnight: the whole app is dark, matching the Figma design — near-black screens, charcoal cards,
// white text, light-violet actions with near-black text on them (5:1 or better), gold coins, red
// LIVE. No pink. Live video screens use the same palette.
const midnight: Palette = {
  background: '#0E0E10',
  surface: '#1C1C20',
  surfaceRaised: '#26262B',
  border: '#33333A',
  divider: '#26262B',
  tabBar: '#121214',
  text: '#FFFFFF',
  textMuted: '#B8B8C2',
  textFaint: '#8C8C98',
  primary: '#A78BFA',
  primaryText: '#140A2E',
  accent: '#A78BFA',
  live: '#E11D48',
  gold: '#FFC24B',
  onGold: '#2A1A00',
  goldSurface: '#241C0C',
  goldBorder: '#4A3A18',
  goldText: '#FFE3A3',
  violet: '#A78BFA',
  violetSurface: '#1E1633',
  violetBorder: '#3B2E66',
  violetText: '#E4DAFF',
  success: '#34C789',
  warning: '#FFC24B',
  danger: '#FF5A61',
  overlay: 'rgba(0,0,0,0.7)',
  gradient: ['#B69CFB', '#A78BFA', '#9B7BF7'] as Gradient,
  glow: 'rgba(167,139,250,0.35)',
  sky: ['#16161A', '#111114', '#0E0E10'] as Gradient,
  glassBorder: '#2A2A30',
  glassFill: 'rgba(255,255,255,0.05)',
  glassSheen: ['rgba(255,255,255,0.12)', 'rgba(255,255,255,0.02)', 'rgba(255,255,255,0)'] as Gradient,
  glassEdge: 'rgba(255,255,255,0.12)',
  accentGradient: ['#B69CFB', '#A78BFA', '#9B7BF7'] as Gradient,
  goldGradient: ['#FFD877', '#FFC24B', '#F5A524'] as Gradient,
  dangerGradient: ['#FF6B72', '#FF5A61', '#E11D48'] as Gradient,
  aurora: null,
};

// Zynalive's look (the "aurora" preset id is kept so brand.json doesn't change): **Liquid Glass**
// (owner, 13 Nov 2026, Figma "Liquid Glass · Components"): a near-black screen with soft blue and
// teal glows, frosted see-through cards with a bright hairline rim and a top sheen, glowing blue
// buttons. Blue, sky, teal and gold only: no purple or pink (owner's rule). Buttons: white on blue.
const BLUE = '#2F7FE4';
const aurora: Palette = {
  background: '#07090C',
  surface: 'rgba(255,255,255,0.07)',
  surfaceRaised: 'rgba(255,255,255,0.11)',
  border: 'rgba(255,255,255,0.14)',
  divider: 'rgba(255,255,255,0.08)',
  // Solid, for sheets and anything drawn over live video.
  tabBar: '#0E131A',
  text: '#F3F4F6',
  textMuted: '#A7B0BD',
  textFaint: '#8B93A1',
  primary: BLUE,
  primaryText: '#FFFFFF',
  accent: '#7CC4FF',
  live: '#E11D48',
  gold: '#F2C94C',
  onGold: '#2A1A00',
  goldSurface: 'rgba(242,201,76,0.12)',
  goldBorder: 'rgba(242,201,76,0.4)',
  goldText: '#FBD38D',
  // The "violet" slots hold a second blue: Zynalive has no purple.
  violet: '#7CC4FF',
  violetSurface: 'rgba(47,127,228,0.16)',
  violetBorder: 'rgba(124,196,255,0.45)',
  violetText: '#BFDBFE',
  success: '#34C789',
  warning: '#F2C94C',
  danger: '#FF5A61',
  overlay: 'rgba(0,0,0,0.6)',
  gradient: ['#3B8EF0', BLUE, '#1E5BB8'] as Gradient,
  glow: 'rgba(47,127,228,0.6)',
  sky: ['#0B1626', '#08101A', '#07090C'] as Gradient,
  glassBorder: 'rgba(255,255,255,0.16)',
  glassFill: 'rgba(255,255,255,0.07)',
  glassSheen: ['rgba(255,255,255,0.16)', 'rgba(255,255,255,0.04)', 'rgba(255,255,255,0)'] as Gradient,
  glassEdge: 'rgba(255,255,255,0.18)',
  accentGradient: ['#3B8EF0', BLUE, '#1E5BB8'] as Gradient,
  goldGradient: ['#FFE08A', '#F2C94C', '#E3A02A'] as Gradient,
  dangerGradient: ['#FF6B72', '#FF5A61', '#E11D48'] as Gradient,
  // Glows: blue from the top left, teal from the right, deep blue rising from the bottom.
  aurora: ['rgba(47,127,228,0.32)', 'rgba(20,184,166,0.16)', 'rgba(30,91,184,0.22)'] as Gradient,
};

// Clean Daylight (owner's pick C, 20 Nov 2026; Figma "App redesign — 3 options" → Option C):
// light pages with white cards, blue primary buttons and real icons; live rooms stay dark (the
// Liquid Glass palette above). Blue, sky, amber and red only: no purple or pink. Text colours meet
// 4.5:1 on #F4F6FB and white.
const daylight: Palette = {
  background: '#F4F6FB',
  surface: '#FFFFFF',
  surfaceRaised: '#FFFFFF',
  border: '#E2E8F0',
  divider: '#EDF1F7',
  tabBar: '#FFFFFF',
  text: '#0F172A',
  textMuted: '#526079',
  textFaint: '#5B6B82',
  primary: '#2563EB',
  primaryText: '#FFFFFF',
  accent: '#0369A1',
  live: '#E11D48',
  gold: '#F59E0B',
  onGold: '#1A1200',
  goldSurface: '#FEF3C7',
  goldBorder: '#FCD34D',
  goldText: '#92400E',
  // The "violet" slots hold the brand blue: Zynalive has no purple.
  violet: '#2563EB',
  violetSurface: '#EFF6FF',
  violetBorder: '#BFDBFE',
  violetText: '#1E40AF',
  success: '#15803D',
  warning: '#B45309',
  danger: '#DC2626',
  overlay: 'rgba(15,23,42,0.45)',
  gradient: ['#1D4ED8', '#2563EB', '#0EA5E9'] as Gradient,
  glow: 'rgba(37,99,235,0.22)',
  sky: ['#EAF0FB', '#F4F6FB', '#F4F6FB'] as Gradient,
  glassBorder: '#E2E8F0',
  glassFill: '#FFFFFF',
  glassSheen: ['rgba(255,255,255,0)', 'rgba(255,255,255,0)', 'rgba(255,255,255,0)'] as Gradient,
  glassEdge: '#E2E8F0',
  accentGradient: ['#2563EB', '#2563EB', '#0EA5E9'] as Gradient,
  goldGradient: ['#FCD34D', '#F59E0B', '#D97706'] as Gradient,
  dangerGradient: ['#F43F5E', '#E11D48', '#BE123C'] as Gradient,
  aurora: null,
};

// Night neon (owner's pick L2, 11 Dec 2026; Canva "App look" options → L2): deep indigo night pages,
// dark violet cards, violet buttons with white text, a magenta-to-violet selected state and cyan
// highlights, gold coins, red LIVE. Live rooms use the same palette. This pick replaces the older
// "no purple" rule for Zynalive. White text meets 4.5:1 on every button colour.
const neon: Palette = {
  background: '#0B0A1F',
  surface: '#16143A',
  surfaceRaised: '#1E1B4B',
  border: '#2E2A66',
  divider: '#1E1B4B',
  tabBar: '#100E2A',
  text: '#FFFFFF',
  textMuted: '#BDB8E6',
  textFaint: '#9590C4',
  primary: '#7C3AED',
  primaryText: '#FFFFFF',
  accent: '#22D3EE',
  live: '#E11D48',
  gold: '#FFC24B',
  onGold: '#2A1A00',
  goldSurface: 'rgba(255,194,75,0.12)',
  goldBorder: 'rgba(255,194,75,0.4)',
  goldText: '#FFE3A3',
  violet: '#B79CFF',
  violetSurface: 'rgba(124,58,237,0.18)',
  violetBorder: 'rgba(183,156,255,0.45)',
  violetText: '#E2D9FF',
  success: '#34C789',
  warning: '#FFC24B',
  danger: '#FF5A61',
  overlay: 'rgba(5,4,18,0.7)',
  gradient: ['#9333EA', '#7C3AED', '#6D28D9'] as Gradient,
  glow: 'rgba(124,58,237,0.55)',
  sky: ['#1A1040', '#0F0B2A', '#0B0A1F'] as Gradient,
  glassBorder: 'rgba(183,156,255,0.22)',
  glassFill: 'rgba(255,255,255,0.06)',
  glassSheen: ['rgba(255,255,255,0.14)', 'rgba(255,255,255,0.03)', 'rgba(255,255,255,0)'] as Gradient,
  glassEdge: 'rgba(183,156,255,0.28)',
  accentGradient: ['#C026D3', '#9333EA', '#7C3AED'] as Gradient,
  goldGradient: ['#FFD877', '#FFC24B', '#F5A524'] as Gradient,
  dangerGradient: ['#FF6B72', '#FF5A61', '#E11D48'] as Gradient,
  // Glows: violet from the top left, cyan from the right, magenta rising from the bottom.
  aurora: ['rgba(124,58,237,0.34)', 'rgba(34,211,238,0.14)', 'rgba(192,38,211,0.18)'] as Gradient,
};

/** Owner console (h1.zynalive.com) look: Figma "Owner portal · Neon command" (owner's pick, 17 Dec 2026). */
export const ownerPalette: Palette = neon;

// Sunset (owner's pick, Style B of "Full app redesign — 3 styles", 16 Dec 2026): warm cream pages,
// white cards, coral-pink buttons and a pink-to-orange gradient on banners, selected tabs and the Go
// live button; gold coins, red LIVE. Live rooms keep the dark palette (aurora). White text meets
// 4.5:1 on the primary and every button gradient stop; the brighter banner gradient is for large
// bold titles only (3:1).
const sunset: Palette = {
  background: '#FFF5F1',
  surface: '#FFFFFF',
  surfaceRaised: '#FFFFFF',
  border: '#F6DDD5',
  divider: '#F9E7E0',
  tabBar: '#FFFFFF',
  text: '#2A1620',
  textMuted: '#6E5560',
  textFaint: '#78606A',
  primary: '#E11D5A',
  primaryText: '#FFFFFF',
  accent: '#C2410C',
  live: '#E11D48',
  gold: '#F59E0B',
  onGold: '#1A1200',
  goldSurface: '#FEF3C7',
  goldBorder: '#FCD34D',
  goldText: '#92400E',
  // The "violet" slots hold the brand coral.
  violet: '#E11D5A',
  violetSurface: '#FFE9EE',
  violetBorder: '#FBC1D0',
  violetText: '#9F1239',
  success: '#15803D',
  warning: '#B45309',
  danger: '#DC2626',
  overlay: 'rgba(42,22,32,0.45)',
  gradient: ['#FF4E7A', '#FF7A66', '#FFA14F'] as Gradient,
  glow: 'rgba(225,29,90,0.22)',
  sky: ['#FFEBE3', '#FFF5F1', '#FFF5F1'] as Gradient,
  glassBorder: '#F6DDD5',
  glassFill: '#FFFFFF',
  glassSheen: ['rgba(255,255,255,0)', 'rgba(255,255,255,0)', 'rgba(255,255,255,0)'] as Gradient,
  glassEdge: '#F6DDD5',
  accentGradient: ['#E11D5A', '#D92D4E', '#C2410C'] as Gradient,
  goldGradient: ['#FCD34D', '#F59E0B', '#D97706'] as Gradient,
  dangerGradient: ['#F43F5E', '#E11D48', '#BE123C'] as Gradient,
  aurora: null,
};

// Sunset night: the dark side of Sunset, for live rooms, party rooms, PK battles and Settings → Dark
// mode. Aurora's near-black page and glass with the Sunset coral for buttons, the Follow button, the
// gift button and selected states (white text on every button colour is 4.6:1 or better).
const sunsetNight: Palette = {
  ...aurora,
  primary: '#E11D5A',
  accent: '#FF8FA8',
  violet: '#FF8FA8',
  violetSurface: 'rgba(225,29,90,0.18)',
  violetBorder: 'rgba(255,143,168,0.45)',
  violetText: '#FFD3DC',
  gradient: ['#E11D5A', '#D92D4E', '#C2410C'] as Gradient,
  glow: 'rgba(225,29,90,0.55)',
  accentGradient: ['#E11D5A', '#D92D4E', '#C2410C'] as Gradient,
  aurora: ['rgba(225,29,90,0.28)', 'rgba(232,89,12,0.14)', 'rgba(124,58,237,0.16)'] as Gradient,
};

// iOS Liquid Glass (owner's pick, 21 Dec 2026; Figma "Whole app: iOS kit direction A-C" → Option C):
// a dark purple-to-blue-to-teal diagonal backdrop behind frosted, hairline-edged glass cards — the
// same glass kit as Aurora, with a coloured gradient backdrop instead of a near-black one. The
// backdrop stops are kept dark on purpose: a glass card lightens whatever sits behind it (its
// `glassFill` is white at 16% opacity), so white body text and the 4.5:1 rule below only hold if
// the stop underneath stays dark even after that blend. Buttons use a separate, brighter version of
// the same three hues (`gradient`/`accentGradient`) — each stop alone passes 4.5:1 with white text.
// Live rooms keep Aurora's own dark palette (reused, not duplicated: Aurora already *is* the dark
// side of this look). No `alt`: like Aurora/Midnight/Neon, this preset has one look, so Settings →
// Dark mode has nothing to switch to for it — same as those three, not a regression.
const iosGlass: Palette = {
  ...aurora,
  background: '#140B29',
  surface: 'rgba(255,255,255,0.09)',
  surfaceRaised: 'rgba(255,255,255,0.14)',
  border: 'rgba(255,255,255,0.18)',
  divider: 'rgba(255,255,255,0.10)',
  tabBar: '#140B29',
  text: '#FFFFFF',
  textMuted: '#D9D4F0',
  textFaint: '#C2BBE0',
  primary: '#E11D5A',
  accent: '#7CC4FF',
  violet: '#B79CFF',
  violetSurface: 'rgba(124,58,237,0.18)',
  violetBorder: 'rgba(183,156,255,0.45)',
  violetText: '#E2D9FF',
  overlay: 'rgba(5,4,18,0.7)',
  // Button gradient: brighter purple→blue→teal than the backdrop, each stop alone 4.5:1+ with white text.
  gradient: ['#7C3AED', '#2F7FE4', '#0B6B61'] as Gradient,
  accentGradient: ['#7C3AED', '#2F7FE4', '#0B6B61'] as Gradient,
  glow: 'rgba(124,58,237,0.5)',
  // The screen backdrop: the diagonal purple→blue→teal gradient from the Figma mockup, darkened so
  // it still passes contrast once a glass card's 16% white fill sits on top of it.
  sky: ['#2E2158', '#163B66', '#063530'] as Gradient,
  glassBorder: 'rgba(255,255,255,0.22)',
  glassFill: 'rgba(255,255,255,0.16)',
  glassSheen: ['rgba(255,255,255,0.18)', 'rgba(255,255,255,0.04)', 'rgba(255,255,255,0)'] as Gradient,
  glassEdge: 'rgba(255,255,255,0.28)',
  aurora: null,
};

/** `light` is the palette for everyday screens, `dark` for live video; `appearance` says which one everyday screens look like. */
type Preset = { light: Palette; dark: Palette; appearance: 'light' | 'dark'; /** The opposite look, for Settings → Dark mode. */ alt?: Palette };
const PRESETS: Record<ThemePreset, Preset> = {
  'glass-sky': { light, dark, appearance: 'light' },
  midnight: { light: midnight, dark: midnight, appearance: 'dark' },
  aurora: { light: aurora, dark: aurora, appearance: 'dark' },
  daylight: { light: daylight, dark: aurora, appearance: 'light', alt: aurora },
  neon: { light: neon, dark: neon, appearance: 'dark' },
  sunset: { light: sunset, dark: sunsetNight, appearance: 'light', alt: sunsetNight },
  'ios-glass': { light: iosGlass, dark: aurora, appearance: 'dark' },
};

/** Mixes a #RRGGBB colour toward black (amount < 0) or white (amount > 0). */
function shade(hex: string, amount: number) {
  const n = parseInt(hex.slice(1), 16);
  const target = amount < 0 ? 0 : 255;
  const mix = (v: number) => Math.round(v + (target - v) * Math.abs(amount)).toString(16).padStart(2, '0');
  return `#${mix(n >> 16)}${mix((n >> 8) & 255)}${mix(n & 255)}`.toUpperCase();
}

/** A brand's own main colour replaces the preset's primary family; everything else stays. */
export function brandPalettes(theme: Brand['theme']): Preset {
  const base = PRESETS[theme.preset] ?? PRESETS['glass-sky'];
  const p = theme.primary;
  if (!p || !/^#[0-9A-Fa-f]{6}$/.test(p)) return base;
  const night = shade(p, 0.55);
  // On a dark palette the brand colour is lightened so near-black text on it stays readable.
  const onDark = (pal: Palette): Palette => ({ ...pal, primary: night, violet: night, accent: night, gradient: [shade(p, 0.35), shade(p, 0.45), night], accentGradient: [shade(p, 0.35), shade(p, 0.45), night], glow: `${night}59` });
  return {
    appearance: base.appearance,
    alt: base.alt,
    light: base.appearance === 'dark'
      ? onDark(base.light)
      : { ...base.light, primary: p, violet: p, violetText: shade(p, -0.3), violetBorder: shade(p, 0.7), violetSurface: shade(p, 0.93), gradient: [shade(p, -0.2), p, shade(p, 0.12)], accentGradient: [shade(p, -0.2), p, shade(p, 0.2)], glow: `${p}47` },
    dark: onDark(base.dark),
  };
}

const palettes = brandPalettes(brand.theme);

/**
 * Whether everyday screens are dark right now: Settings → Dark mode (Light / Dark / Use phone
 * setting), for presets that have an opposite look; otherwise the preset's own look.
 */
export function useIsDark() {
  const mode = usePreference('themeMode');
  const phone = useColorScheme();
  if (!palettes.alt) return palettes.appearance === 'dark';
  if (mode === 'system') return phone ? phone === 'dark' : palettes.appearance === 'dark';
  return mode === 'dark';
}

/**
 * Screens drawn on a dark backdrop whatever the app look is (the loading and sign-in pages over the
 * live-card wall): everything inside uses the dark palette. `<ForceDark.Provider value>`.
 */
export const ForceDark = createContext(false);

/** The owner console (h1.zynalive.com): always Neon command, whatever the app's own look or dark-mode setting. */
export const ForceOwnerTheme = createContext(false);

/**
 * The signed-out auth flow (welcome, sign-in, phone, Zynalive ID, sign-up, forgot-password): always
 * "Golden Hour" (owner's pick, 23 Dec 2026, Figma "Login + loading options A-C" → Option 2) — warm
 * cream pages, white cards, a coral-to-orange gradient CTA — whatever the rest of the app's own look
 * or dark-mode setting is. Reuses the existing `sunset` palette unchanged (built and contrast-checked
 * for Style B of the 16 Dec "Full app redesign" round); this just applies it outside that preset too.
 */
export const ForceAuthTheme = createContext(false);

export function useTheme() {
  const breakpoint = useBreakpoint();
  const forced = useContext(ForceDark);
  const owner = useContext(ForceOwnerTheme);
  const authLight = useContext(ForceAuthTheme);
  const systemDark = useIsDark();
  const dark = authLight ? false : systemDark || forced || owner;
  const c = owner
    ? ownerPalette
    : authLight
    ? sunset
    : forced
    ? (palettes.appearance === 'dark' ? palettes.light : (palettes.alt ?? palettes.dark))
    : (!!palettes.alt && dark !== (palettes.appearance === 'dark') ? palettes.alt : palettes.light);
  return { c, scheme: dark ? ('dark' as const) : ('light' as const), spacing, radius, type, breakpoint, hPadding: H_PADDING[breakpoint] } as const;
}

/** The preset's default look (before Settings → Dark mode); screens use useIsDark(). */
export const appIsDark = palettes.appearance === 'dark';
/** True when this brand has a second look the Dark mode setting can switch to. */
export const hasDarkModeSetting = !!palettes.alt;

// Live video screens (live rooms, party rooms, going live, PK battles) are always dark.
export const liveColors = palettes.dark;
