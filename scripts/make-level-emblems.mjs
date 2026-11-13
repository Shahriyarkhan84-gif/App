// Renders the level emblems (Figma kit "Level/Emblem"; owner, 13 Nov: multi-colour, realistic, no box):
// a cut gem for Wealth levels and a studio mic for Host levels, one colour set per level group, with
// light, shine and a soft shadow so they read as real objects.
// Run: node scripts/make-level-emblems.mjs  → assets/levels/{wealth,host}-<group>.png (+ .svg for Figma)
import { writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';

const { chromium } = createRequire(import.meta.url)('playwright');

// light, main, accent, deep (no pink or purple).
export const GROUPS = {
  bronze: ['#FFE2BF', '#D08A55', '#F2B33D', '#6E3F1F'],
  silver: ['#FFFFFF', '#B7C3D0', '#7DD3FC', '#4B5563'],
  gold: ['#FFF4C2', '#F5B82E', '#F97316', '#8A5A06'],
  crystal: ['#E0FBFF', '#22C3E0', '#22C55E', '#0B5E70'],
  sapphire: ['#DCEBFF', '#2F7FE4', '#14B8A6', '#14306B'],
};

const lin = (id, a, b, x1 = 0, y1 = 0, x2 = 0, y2 = 1) => `<linearGradient id="${id}" x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}"><stop offset="0" stop-color="${a}"/><stop offset="1" stop-color="${b}"/></linearGradient>`;
const poly = (pts, f) => `<polygon points="${pts.map((p) => p.join(',')).join(' ')}" fill="${f}"/>`;
const sparkle = (x, y, r) => `<path d="M${x} ${y - r} Q${x} ${y} ${x + r} ${y} Q${x} ${y} ${x} ${y + r} Q${x} ${y} ${x - r} ${y} Q${x} ${y} ${x} ${y - r} Z" fill="#FFFFFF"/>`;

export const gem = ([l, m, a, d]) => `
<defs>
  ${lin('t', l, m)}${lin('ca', a, m)}${lin('cb', l, a, 1, 0, 0, 1)}
  ${lin('p1', m, d)}${lin('p2', l, m)}${lin('p3', a, d)}${lin('p4', l, a)}
  <radialGradient id="glow" cx="0.5" cy="0.5" r="0.5"><stop offset="0" stop-color="${m}" stop-opacity="0.55"/><stop offset="1" stop-color="${m}" stop-opacity="0"/></radialGradient>
  <radialGradient id="sh" cx="0.5" cy="0.5" r="0.5"><stop offset="0" stop-color="#000" stop-opacity="0.55"/><stop offset="1" stop-color="#000" stop-opacity="0"/></radialGradient>
</defs>
<circle cx="256" cy="250" r="240" fill="url(#glow)"/>
<ellipse cx="256" cy="470" rx="150" ry="22" fill="url(#sh)"/>
${poly([[150, 80], [362, 80], [452, 180], [60, 180]], 'url(#t)')}
${poly([[200, 80], [312, 80], [342, 180], [170, 180]], 'url(#cb)')}
${poly([[150, 80], [200, 80], [170, 180], [60, 180]], 'url(#ca)')}
${poly([[312, 80], [362, 80], [452, 180], [342, 180]], 'url(#ca)')}
${poly([[60, 180], [170, 180], [256, 455]], 'url(#p1)')}
${poly([[170, 180], [256, 180], [256, 455]], 'url(#p2)')}
${poly([[256, 180], [342, 180], [256, 455]], 'url(#p3)')}
${poly([[342, 180], [452, 180], [256, 455]], 'url(#p4)')}
${poly([[214, 180], [298, 180], [256, 340]], `${l}`)}
<polygon points="200,80 312,80 342,180 170,180" fill="#FFFFFF" opacity="0.18"/>
<polyline points="60,180 452,180" stroke="#FFFFFF" stroke-opacity="0.8" stroke-width="5" fill="none"/>
<polyline points="150,80 362,80" stroke="#FFFFFF" stroke-opacity="0.9" stroke-width="4" fill="none"/>
<polygon points="182,96 232,96 214,170 120,170" fill="#FFFFFF" opacity="0.35"/>
${sparkle(330, 112, 34)}${sparkle(150, 230, 18)}`;

export const mic = ([l, m, a, d]) => `
<defs>
  ${lin('cap', l, m, 0, 0, 1, 0)}${lin('capd', m, d, 0, 0, 1, 0)}${lin('ring', l, a, 0, 0, 1, 0)}
  ${lin('arm', a, d, 0, 0, 1, 0)}${lin('base', l, d)}
  <radialGradient id="glow" cx="0.5" cy="0.5" r="0.5"><stop offset="0" stop-color="${m}" stop-opacity="0.5"/><stop offset="1" stop-color="${m}" stop-opacity="0"/></radialGradient>
  <radialGradient id="sh" cx="0.5" cy="0.5" r="0.5"><stop offset="0" stop-color="#000" stop-opacity="0.55"/><stop offset="1" stop-color="#000" stop-opacity="0"/></radialGradient>
  <pattern id="mesh" width="16" height="16" patternUnits="userSpaceOnUse"><circle cx="8" cy="8" r="3.2" fill="${d}" opacity="0.45"/></pattern>
  <clipPath id="capclip"><rect x="176" y="36" width="160" height="268" rx="80"/></clipPath>
</defs>
<circle cx="256" cy="230" r="230" fill="url(#glow)"/>
<ellipse cx="256" cy="476" rx="130" ry="18" fill="url(#sh)"/>
<rect x="176" y="36" width="160" height="268" rx="80" fill="url(#cap)"/>
<g clip-path="url(#capclip)">
  <rect x="176" y="36" width="160" height="268" fill="url(#mesh)"/>
  <rect x="296" y="36" width="40" height="268" fill="url(#capd)" opacity="0.7"/>
  <rect x="176" y="160" width="160" height="28" fill="url(#ring)"/>
  <rect x="176" y="160" width="160" height="6" fill="#FFFFFF" opacity="0.6"/>
  <rect x="200" y="56" width="22" height="210" rx="11" fill="#FFFFFF" opacity="0.55"/>
</g>
<path d="M116 226 C116 420 396 420 396 226" stroke="url(#arm)" stroke-width="30" fill="none" stroke-linecap="round"/>
<path d="M122 236 C130 380 220 400 256 400" stroke="#FFFFFF" stroke-opacity="0.35" stroke-width="7" fill="none" stroke-linecap="round"/>
<rect x="240" y="372" width="32" height="66" rx="12" fill="url(#arm)"/>
<rect x="160" y="428" width="192" height="38" rx="19" fill="url(#base)"/>
<rect x="176" y="432" width="120" height="8" rx="4" fill="#FFFFFF" opacity="0.5"/>
${sparkle(322, 86, 26)}`;

export const svg = (body) => `<svg xmlns="http://www.w3.org/2000/svg" width="512" height="512" viewBox="0 0 512 512">${body}</svg>`;

if (process.argv[1]?.endsWith('make-level-emblems.mjs')) {
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 512, height: 512 } });
  for (const [name, colours] of Object.entries(GROUPS)) {
    for (const [kind, draw] of [['wealth', gem], ['host', mic]]) {
      const s = svg(draw(colours));
      await page.setContent(`<html><body style="margin:0;background:transparent">${s}</body></html>`);
      const out = `assets/levels/${kind}-${name}.png`;
      await page.locator('svg').screenshot({ path: out, omitBackground: true });
      if (process.argv.includes('--svg')) writeFileSync(`${process.env.SVG_OUT ?? '.'}/${kind}-${name}.svg`, s);
      console.log('wrote', out);
    }
  }
  await browser.close();
}
