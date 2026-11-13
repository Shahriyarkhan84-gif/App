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
// The diamond's 2–3 colours per group.
export const GEM = {
  bronze: ['#F6B98A', '#D9823F', '#F2B33D'],
  silver: ['#E6EEF6', '#9FB2C6', '#7DD3FC'],
  gold: ['#FFE07A', '#F5B82E', '#F97316'],
  crystal: ['#7FE7F7', '#14B8D6', '#22C55E'],
  sapphire: ['#8EC1FF', '#2F7FE4', '#14B8A6'],
};

const lin = (id, a, b, x1 = 0, y1 = 0, x2 = 0, y2 = 1) => `<linearGradient id="${id}" x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}"><stop offset="0" stop-color="${a}"/><stop offset="1" stop-color="${b}"/></linearGradient>`;
const poly = (pts, f) => `<polygon points="${pts.map((p) => p.join(',')).join(' ')}" fill="${f}"/>`;
const sparkle = (x, y, r) => `<path d="M${x} ${y - r} Q${x} ${y} ${x + r} ${y} Q${x} ${y} ${x} ${y + r} Q${x} ${y} ${x - r} ${y} Q${x} ${y} ${x} ${y - r} Z" fill="#FFFFFF"/>`;

// Glass brilliant-cut diamond in 2–3 colours (owner, 13 Nov: "real diamond, glassy, 2-3 colours"):
// a ring of crown facets, a two-ring pavilion to the culet, see-through facets with white edges,
// a bright table, reflections and sparkles.
const mix = (h, k, t) => {
  const p = (x) => [1, 3, 5].map((i) => parseInt(x.slice(i, i + 2), 16));
  const [a, b] = [p(h), p(k)];
  return `#${a.map((v, i) => Math.round(v + (b[i] - v) * t).toString(16).padStart(2, '0')).join('')}`;
};
export const gem = ([c1, c2, c3]) => {
  const cols = [c1, c2, c3];
  const T = [150, 203, 256, 309, 362].map((x) => [x, 100]);
  const G = [40, 112, 184, 256, 328, 400, 472].map((x) => [x, 200]);
  const M = G.map(([x]) => [256 + (x - 256) * 0.42, 330]);
  const C = [256, 468];
  const tris = [];
  // crown: zig-zag between the table edge (5 points) and the girdle (7 points)
  let i = 0; let j = 0;
  while (i < T.length - 1 || j < G.length - 1) {
    const useG = j < G.length - 1 && (i === T.length - 1 || (j + 1) / (G.length - 1) <= (i + 1) / (T.length - 1));
    if (useG) { tris.push([T[i], G[j], G[j + 1]]); j++; } else { tris.push([G[j], T[i], T[i + 1]]); i++; }
  }
  const crown = tris.length;
  for (let k = 0; k < G.length - 1; k++) {
    tris.push([G[k], G[k + 1], M[k]]); tris.push([G[k + 1], M[k + 1], M[k]]); tris.push([M[k], M[k + 1], C]);
  }
  const defs = cols.map((c, n) => [
    `<linearGradient id="u${n}" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${mix(c, '#FFFFFF', 0.55)}"/><stop offset="1" stop-color="${c}"/></linearGradient>`,
    `<linearGradient id="d${n}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${c}"/><stop offset="1" stop-color="${mix(c, '#0B1020', 0.45)}"/></linearGradient>`,
  ].join('')).join('');
  const facets = tris.map((t, n) => {
    const top = n < crown;
    const col = (n * 2 + (top ? 0 : 1)) % cols.length;
    const op = top ? 0.88 : 0.82 - (n % 3) * 0.08;
    return `<polygon points="${t.map((q) => q.join(',')).join(' ')}" fill="url(#${top ? 'u' : 'd'}${col})" fill-opacity="${op.toFixed(2)}" stroke="#FFFFFF" stroke-opacity="0.55" stroke-width="2" stroke-linejoin="round"/>`;
  }).join('');
  return `
<defs>${defs}
  <linearGradient id="tab" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#FFFFFF" stop-opacity="0.95"/><stop offset="1" stop-color="${c1}" stop-opacity="0.35"/></linearGradient>
  <radialGradient id="glow" cx="0.5" cy="0.5" r="0.5"><stop offset="0" stop-color="${c2}" stop-opacity="0.5"/><stop offset="1" stop-color="${c2}" stop-opacity="0"/></radialGradient>
  <radialGradient id="sh" cx="0.5" cy="0.5" r="0.5"><stop offset="0" stop-color="#000" stop-opacity="0.5"/><stop offset="1" stop-color="#000" stop-opacity="0"/></radialGradient>
</defs>
<circle cx="256" cy="260" r="236" fill="url(#glow)"/>
<ellipse cx="256" cy="482" rx="140" ry="18" fill="url(#sh)"/>
${facets}
<polygon points="150,100 362,100 330,118 182,118" fill="url(#tab)"/>
<polyline points="40,200 472,200" stroke="#FFFFFF" stroke-opacity="0.9" stroke-width="4" fill="none"/>
<polygon points="64,196 150,104 172,104 96,196" fill="#FFFFFF" opacity="0.4"/>
<polygon points="200,220 236,220 252,420" fill="#FFFFFF" opacity="0.28"/>
${sparkle(352, 104, 30)}${sparkle(132, 236, 16)}${sparkle(300, 300, 12)}`;
};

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
