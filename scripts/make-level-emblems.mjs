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
// The diamond's 2–3 colours per group: clearly different hues flowing across one stone (owner, 13 Nov).
export const GEM = {
  bronze: ['#D9823F', '#F2C94C', '#14B8A6'],
  silver: ['#CBD5E1', '#38BDF8', '#22C55E'],
  gold: ['#F97316', '#F5B82E', '#22C55E'],
  crystal: ['#22D3EE', '#22C55E', '#F2C94C'],
  sapphire: ['#2F7FE4', '#14B8A6', '#F2C94C'],
};

const lin = (id, a, b, x1 = 0, y1 = 0, x2 = 0, y2 = 1) => `<linearGradient id="${id}" x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}"><stop offset="0" stop-color="${a}"/><stop offset="1" stop-color="${b}"/></linearGradient>`;
const sparkle = (x, y, r) => `<path d="M${x} ${y - r} Q${x} ${y} ${x + r} ${y} Q${x} ${y} ${x} ${y + r} Q${x} ${y} ${x - r} ${y} Q${x} ${y} ${x} ${y - r} Z" fill="#FFFFFF"/>`;

// Diamond: front view like the owner's reference photo (13 Nov), drawn by us, in the group's
// 2–3 colours flowing across the stone; facets have fixed light and dark shades so it sparkles.
const hx = (x) => [1, 3, 5].map((i) => parseInt(x.slice(i, i + 2), 16));
const toHex = (a) => '#' + a.map((v) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0')).join('');
const mixA = (a, b, t) => a.map((v, i) => v + (b[i] - v) * t);
// colour of a facet: position along the 2–3 colour flow (t 0..1) and a light value (-1 dark .. +1 white)
const flowCol = (cols, t, light) => {
  const c = cols.map(hx); const n = c.length - 1; const s = Math.max(0, Math.min(0.9999, t)) * n; const k = Math.floor(s);
  const base = mixA(c[k], c[k + 1], s - k);
  return toHex(light >= 0 ? mixA(base, [255, 255, 255], light * 0.5) : base.map((v) => v * (1 + light * 0.8)));
};
const pt = (cx, cy, r, a) => [cx + r * Math.cos(a), cy + r * Math.sin(a)];
const P = (pts, f, o = 1) => `<polygon points="${pts.map((p) => p.map((v) => v.toFixed(1)).join(',')).join(' ')}" fill="${f}" fill-opacity="${o}" stroke="#FFFFFF" stroke-opacity="0.22" stroke-width="1.2" stroke-linejoin="round"/>`;
const flowT = ([x, y]) => Math.max(0, Math.min(1, ((x - 40) / 432) * 0.8 + ((y - 120) / 330) * 0.2));
const cen = (pts) => [pts.reduce((s, p) => s + p[0], 0) / pts.length, pts.reduce((s, p) => s + p[1], 0) / pts.length];
// pseudo-random but fixed light pattern so facets sparkle like a real stone
const L = (i, j) => [0.55, -0.35, 0.15, 0.7, -0.15, 0.35, -0.45, 0.05][(i * 3 + j * 5) % 8];

export function gem(cols) {
  const out = [];
  const W = [40, 76, 112, 148, 184, 220, 256, 292, 328, 364, 400, 436, 472];         // girdle points
  const gy = (x) => 214 + 6 * Math.cos(((x - 256) / 216) * Math.PI / 2);              // girdle slight curve
  const G = W.map((x) => [x, gy(x)]);
  const T = [150, 185, 221, 256, 291, 327, 362].map((x) => [x, 132]);                 // table edge
  const B = [92, 150, 203, 256, 309, 362, 420].map((x, i) => [x, i === 0 || i === 6 ? 196 : 170]); // bezel row
  const M = W.map((x) => [256 + (x - 256) * 0.5, 330]);                               // pavilion mid ring
  const C = [256, 452];
  const lt = (i, j) => [0.7, -0.25, -0.6, 0.45, 0.05, -0.45, 0.85, -0.3, 0.3, -0.7][(i * 7 + j * 3) % 10];
  const add = (pts, i, j, o = 1) => out.push(P(pts, flowCol(cols, flowT(cen(pts)), lt(i, j)), o));
  // crown: table edge → bezel row → girdle
  for (let k = 0; k < T.length - 1; k++) { add([T[k], T[k + 1], B[k + 1]], k, 0); add([T[k], B[k + 1], B[k]], k, 1); }
  add([T[0], B[0], [40, gy(40)]], 9, 2); add([T[6], B[6], [472, gy(472)]], 8, 3);
  for (let k = 0; k < B.length - 1; k++) {
    const g0 = G[2 * k], g1 = G[2 * k + 1], g2 = G[2 * k + 2];
    add([B[k], g0, g1], k, 4); add([B[k], g1, B[k + 1]], k, 5); add([B[k + 1], g1, g2], k, 6);
  }
  // pavilion: girdle → mid ring → culet
  for (let k = 0; k < G.length - 1; k++) {
    add([G[k], G[k + 1], M[k]], k, 7); add([G[k + 1], M[k + 1], M[k]], k, 8); add([M[k], M[k + 1], C], k, 9);
  }
  return `<defs><radialGradient id="g" cx="0.5" cy="0.5" r="0.5"><stop offset="0" stop-color="${cols[1]}" stop-opacity="0.45"/><stop offset="1" stop-color="${cols[1]}" stop-opacity="0"/></radialGradient>
  <linearGradient id="tb" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#FFFFFF" stop-opacity="0.95"/><stop offset="0.5" stop-color="${cols[0]}" stop-opacity="0.6"/><stop offset="1" stop-color="#FFFFFF" stop-opacity="0.9"/></linearGradient>
  <radialGradient id="sh" cx="0.5" cy="0.5" r="0.5"><stop offset="0" stop-color="#000" stop-opacity="0.45"/><stop offset="1" stop-color="#000" stop-opacity="0"/></radialGradient></defs>
  <circle cx="256" cy="270" r="240" fill="url(#g)"/><ellipse cx="256" cy="478" rx="120" ry="14" fill="url(#sh)"/>
  ${out.join('')}
  <polygon points="150,132 362,132 356,140 156,140" fill="url(#tb)"/>
  <polyline points="${G.map((p) => p.map((v) => v.toFixed(1)).join(',')).join(' ')}" stroke="#FFFFFF" stroke-opacity="0.95" stroke-width="3.5" fill="none"/>
  <polygon points="70,206 150,140 190,142 108,214" fill="#FFFFFF" opacity="0.45"/>
  <polygon points="300,140 356,138 440,206 404,210" fill="#FFFFFF" opacity="0.18"/>
  <polygon points="150,226 196,226 246,410" fill="#FFFFFF" opacity="0.22"/>
  
  <ellipse cx="256" cy="150" rx="70" ry="8" fill="#FFFFFF" opacity="0.5"/>
  ${sparkle(352, 128, 30)}${sparkle(120, 190, 16)}${sparkle(330, 260, 12)}`;
}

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
      const s = svg(draw(kind === 'wealth' ? GEM[name] : colours));
      await page.setContent(`<html><body style="margin:0;background:transparent">${s}</body></html>`);
      const out = `assets/levels/${kind}-${name}.png`;
      await page.locator('svg').screenshot({ path: out, omitBackground: true });
      if (process.argv.includes('--svg')) writeFileSync(`${process.env.SVG_OUT ?? '.'}/${kind}-${name}.svg`, s);
      console.log('wrote', out);
    }
  }
  await browser.close();
}
