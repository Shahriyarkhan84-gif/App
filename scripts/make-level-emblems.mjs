// Renders the level emblems (Zynalive's own art): a faceted gem for Wealth levels and a faceted
// crystal shield for Host levels, one per level group, in flat facet colours (no gradients).
// Run: node scripts/make-level-emblems.mjs  → assets/levels/{wealth,host}-<group>.png
import { createRequire } from 'node:module';

const { chromium } = createRequire(import.meta.url)('playwright');

// Light, base, dark facet shades per group (Bronze, Silver, Gold, Crystal, Sapphire).
const GROUPS = {
  bronze: ['#F1C7A2', '#C8875A', '#8E5A36'],
  silver: ['#EEF2F6', '#A7B4C2', '#6B7785'],
  gold: ['#FFE3A3', '#F2B33D', '#B07C1E'],
  crystal: ['#B7F0FA', '#06B6D4', '#04798D'],
  sapphire: ['#BFD8FA', '#2F7FE4', '#1D529A'],
};

// Brilliant-cut gem: table on top, crown facets, pavilion down to a point.
const gem = ([l, b, d]) => `
  <polygon points="150,70 362,70 452,170 60,170" fill="${b}"/>
  <polygon points="200,70 312,70 342,170 170,170" fill="${l}"/>
  <polygon points="150,70 200,70 170,170 60,170" fill="${d}" opacity="0.55"/>
  <polygon points="312,70 362,70 452,170 342,170" fill="${l}" opacity="0.6"/>
  <polygon points="60,170 170,170 256,450" fill="${d}"/>
  <polygon points="170,170 342,170 256,450" fill="${b}"/>
  <polygon points="342,170 452,170 256,450" fill="${l}" opacity="0.85"/>
  <polygon points="214,170 298,170 256,330" fill="${l}" opacity="0.5"/>
  <polyline points="60,170 452,170" stroke="#FFFFFF" stroke-opacity="0.55" stroke-width="4" fill="none"/>`;

// Crystal shield: six-sided crest cut into facets, with a centre bar for the host's mic.
const shield = ([l, b, d]) => `
  <polygon points="256,40 440,130 440,330 256,470 72,330 72,130" fill="${b}"/>
  <polygon points="256,40 440,130 256,200" fill="${l}"/>
  <polygon points="256,40 72,130 256,200" fill="${l}" opacity="0.7"/>
  <polygon points="72,130 256,200 72,330" fill="${d}" opacity="0.8"/>
  <polygon points="440,130 256,200 440,330" fill="${b}"/>
  <polygon points="72,330 256,200 256,470" fill="${d}"/>
  <polygon points="440,330 256,200 256,470" fill="${b}" opacity="0.85"/>
  <rect x="226" y="150" width="60" height="120" rx="30" fill="#FFFFFF"/>
  <path d="M196 250 a60 60 0 0 0 120 0" stroke="#FFFFFF" stroke-width="16" fill="none" stroke-linecap="round"/>
  <rect x="248" y="310" width="16" height="44" rx="8" fill="#FFFFFF"/>`;

const svg = (body) => `<svg xmlns="http://www.w3.org/2000/svg" width="512" height="512" viewBox="0 0 512 512">${body}</svg>`;

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 512, height: 512 } });
for (const [name, shades] of Object.entries(GROUPS)) {
  for (const [kind, draw] of [['wealth', gem], ['host', shield]]) {
    await page.setContent(`<html><body style="margin:0;background:transparent">${svg(draw(shades))}</body></html>`);
    const out = `assets/levels/${kind}-${name}.png`;
    await page.locator('svg').screenshot({ path: out, omitBackground: true });
    console.log('wrote', out);
  }
}
await browser.close();
