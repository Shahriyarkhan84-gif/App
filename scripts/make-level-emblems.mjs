// Renders the level emblems from the Figma Level kit "Level/Emblem" (owner, 13 Nov: multi-colour,
// no box): a faceted gem for Wealth levels and a mic for Host levels, one colour set per level group.
// Run: node scripts/make-level-emblems.mjs  → assets/levels/{wealth,host}-<group>.png
import { createRequire } from 'node:module';

const { chromium } = createRequire(import.meta.url)('playwright');

// light, main, accent, deep — same as the Figma kit (no pink or purple).
const GROUPS = {
  bronze: ['#FCD9A8', '#C8875A', '#F2B33D', '#8E5A36'],
  silver: ['#F1F5F9', '#A7B4C2', '#7DD3FC', '#5B6675'],
  gold: ['#FDE68A', '#F2B33D', '#F97316', '#B07C1E'],
  crystal: ['#A5F3FC', '#06B6D4', '#22C55E', '#0E7490'],
  sapphire: ['#BFDBFE', '#2F7FE4', '#14B8A6', '#1E3A8A'],
};

const poly = (pts, c) => `<polygon points="${pts.map((p) => p.join(',')).join(' ')}" fill="${c}"/>`;
const gem = ([l, m, a, d]) => [
  poly([[150, 70], [362, 70], [452, 170], [60, 170]], m), poly([[200, 70], [312, 70], [342, 170], [170, 170]], l),
  poly([[150, 70], [200, 70], [170, 170], [60, 170]], a), poly([[312, 70], [362, 70], [452, 170], [342, 170]], a),
  poly([[60, 170], [170, 170], [256, 450]], d), poly([[170, 170], [256, 170], [256, 450]], m),
  poly([[256, 170], [342, 170], [256, 450]], a), poly([[342, 170], [452, 170], [256, 450]], l),
  poly([[214, 170], [298, 170], [256, 330]], l),
].join('');
const mic = ([l, m, a, d]) => `
  <rect x="176" y="40" width="160" height="270" rx="80" fill="${m}"/>
  <path d="M256 40 a80 80 0 0 1 80 80 v110 a80 80 0 0 1 -80 80 z" fill="${l}"/>
  <rect x="176" y="160" width="160" height="26" fill="${a}"/>
  <rect x="176" y="210" width="160" height="14" fill="${a}"/>
  <path d="M116 230 C116 420 396 420 396 230" stroke="${d}" stroke-width="30" fill="none" stroke-linecap="round"/>
  <rect x="240" y="372" width="32" height="66" rx="12" fill="${d}"/>
  <rect x="168" y="430" width="176" height="34" rx="17" fill="${a}"/>`;

const svg = (body) => `<svg xmlns="http://www.w3.org/2000/svg" width="512" height="512" viewBox="0 0 512 512">${body}</svg>`;

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 512, height: 512 } });
for (const [name, colours] of Object.entries(GROUPS)) {
  for (const [kind, draw] of [['wealth', gem], ['host', mic]]) {
    await page.setContent(`<html><body style="margin:0;background:transparent">${svg(draw(colours))}</body></html>`);
    const out = `assets/levels/${kind}-${name}.png`;
    await page.locator('svg').screenshot({ path: out, omitBackground: true });
    console.log('wrote', out);
  }
}
await browser.close();
