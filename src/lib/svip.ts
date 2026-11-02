// SVIP levels (V1–V6) come from the diamonds a person has bought (coin_transactions kind 'purchase',
// minus refunds/chargebacks). Display only for now: privileges are listed but not yet applied anywhere
// (see docs/ECONOMY.md).

export type PrivilegeId = 'medal' | 'name' | 'entrance' | 'frame' | 'gifts' | 'manager';
export type Privilege = {
  id: PrivilegeId;
  icon: 'medal-outline' | 'text-outline' | 'flag-outline' | 'aperture-outline' | 'gift-outline' | 'person-outline';
  title: string;
  body: string;
  from: number;
};

/** SVIP perks (Figma "SVIP · earned levels"): one per level, kept at every level above it. */
export const PRIVILEGES: Privilege[] = [
  { id: 'medal', icon: 'medal-outline', title: 'SVIP medal', body: 'An SVIP medal next to your name on your profile and in live chat.', from: 1 },
  { id: 'name', icon: 'text-outline', title: 'Honour name colour', body: 'Your name shows in your honour colour in live chat.', from: 2 },
  { id: 'entrance', icon: 'flag-outline', title: 'Entrance banner', body: 'Everyone in the room sees a banner when you arrive.', from: 3 },
  { id: 'frame', icon: 'aperture-outline', title: 'Honour frame', body: 'An honour frame around your profile photo.', from: 4 },
  { id: 'gifts', icon: 'gift-outline', title: 'SVIP gifts', body: 'Send gifts only SVIPs can send.', from: 5 },
  { id: 'manager', icon: 'person-outline', title: 'Personal manager', body: 'A personal manager for your account and support.', from: 6 },
];

// Each level card has its own blue, from sky to night (white text stays readable on all of them).
export type SvipLevel = { level: number; need: number; tagline: string; colors: [string, string] };

export const SVIP_LEVELS: SvipLevel[] = [
  { level: 1, need: 1_000, tagline: 'Your first VIP medal', colors: ['#0284C7', '#0369A1'] },
  { level: 2, need: 5_000, tagline: 'Stand out with a coloured name', colors: ['#0369A1', '#075985'] },
  { level: 3, need: 20_000, tagline: 'Arrive with an entrance effect', colors: ['#0E7490', '#155E75'] },
  { level: 4, need: 50_000, tagline: 'Wear the exclusive VIP frame', colors: ['#075985', '#0C4A6E'] },
  { level: 5, need: 100_000, tagline: 'Send gifts only VIPs can send', colors: ['#1D4ED8', '#1E3A8A'] },
  { level: 6, need: 300_000, tagline: 'Top tier with priority support', colors: ['#0C2340', '#061826'] },
];

/** Privileges a level includes (everything unlocked at or below it). */
export function privilegesFor(level: number) {
  return PRIVILEGES.filter((p) => p.from <= level);
}

/** Current level (0 = none), the next level and progress (0–1) towards it, from diamonds bought. */
export function svipProgress(bought: number) {
  const current = [...SVIP_LEVELS].reverse().find((l) => bought >= l.need) ?? null;
  const next = SVIP_LEVELS.find((l) => bought < l.need) ?? null;
  const from = current?.need ?? 0;
  const progress = next ? Math.min(1, Math.max(0, (bought - from) / (next.need - from))) : 1;
  return { level: current?.level ?? 0, current, next, progress, toNext: next ? next.need - bought : 0 };
}
