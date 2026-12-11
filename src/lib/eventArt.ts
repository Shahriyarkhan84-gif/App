import type { AppEvent } from './events';

// Event art (owner's pick E3 "Neon night", Canva, 11 Dec 2026): text-free backgrounds with the art in
// the right third, so the event's own title is drawn on the left.
export const EVENT_ART: Record<AppEvent['kind'], number> = {
  gifting: require('../../assets/events/gift-race.webp'),
  pk_battle: require('../../assets/events/pk-battle.webp'),
};
export const NEON_CYAN = '#22D3EE';
/** Text on the cyan buttons (about 11:1). */
export const ON_CYAN = '#0B0A1F';
