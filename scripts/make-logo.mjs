// Renders every logo PNG from one definition: the "Ring Z" mark on the teal-to-blue tile
// (owner's pick "B · Teal → blue", 7 Nov 2026; no purple or pink). Run: node scripts/make-logo.mjs
import { readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';

// Playwright is the machine's own copy (not an app dependency), as in store-screenshots.mjs.
const { chromium } = createRequire(import.meta.url)('playwright');

const STOPS = ['#2DD4BF', '#0EA5E9', '#1D4ED8'];
const grad = `<linearGradient id="g" x1="0" y1="0" x2="1" y2="1">${STOPS.map((c, i) => `<stop offset="${i / (STOPS.length - 1)}" stop-color="${c}"/>`).join('')}</linearGradient>`;
// The mark on a 1024 grid: ring (r 300, 40 wide) and a round-capped Z.
const mark = (color = '#FFFFFF', ring = '#F2F6FF') =>
  `<circle cx="512" cy="512" r="300" fill="none" stroke="${ring}" stroke-width="40"/>` +
  `<path d="M380 390 H645 L380 634 H645" fill="none" stroke="${color}" stroke-width="76" stroke-linecap="round" stroke-linejoin="round"/>`;
const svg = (body, size = 1024) => `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 1024 1024"><defs>${grad}</defs>${body}</svg>`;

export const LOGO_SVG = svg(`<rect width="1024" height="1024" rx="226" fill="url(#g)"/>${mark()}`);
const files = {
  'assets/icon.png': [svg(`<rect width="1024" height="1024" fill="url(#g)"/>${mark()}`), 1024],
  'assets/android-icon-background.png': [svg(`<rect width="1024" height="1024" fill="url(#g)"/>`), 1024],
  // Android adaptive icon: the mark inside the safe zone (about 39% of the tile, as before).
  'assets/android-icon-foreground.png': [svg(`<g transform="translate(512 512) scale(0.622) translate(-512 -512)">${mark()}</g>`), 1024],
  'assets/android-icon-monochrome.png': [svg(`<g transform="translate(512 512) scale(0.622) translate(-512 -512)">${mark('#FFFFFF', '#FFFFFF')}</g>`), 1024],
  'assets/splash-icon.png': [LOGO_SVG, 1024],
  'assets/logo.png': [LOGO_SVG, 512],
  'public/logo.png': [LOGO_SVG, 512],
  'assets/favicon.png': [LOGO_SVG, 48],
};

const browser = await chromium.launch();
const page = await browser.newPage();
for (const [out, [s, size]] of Object.entries(files)) {
  await page.setViewportSize({ width: size, height: size });
  await page.setContent(`<html><body style="margin:0;background:transparent">${s.replace('width="1024" height="1024" viewBox', `width="${size}" height="${size}" viewBox`)}</body></html>`);
  await page.locator('svg').screenshot({ path: out, omitBackground: true });
  console.log('wrote', out);
}
// Share image (og:image): the tile, the wordmark and the tagline on a soft sky background.
// Fonts are embedded (a page set with setContent can't load file:// URLs).
const font = (f) => `url(data:font/ttf;base64,${readFileSync(`node_modules/@expo-google-fonts/${f}`).toString('base64')})`;
await page.setViewportSize({ width: 1024, height: 1024 });
await page.setContent(`<html><head><style>
@font-face{font-family:B;src:${font('bricolage-grotesque/800ExtraBold/BricolageGrotesque_800ExtraBold.ttf')}}
@font-face{font-family:D;src:${font('dm-sans/500Medium/DMSans_500Medium.ttf')}}
body{margin:0;width:1024px;height:1024px;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:34px;background:linear-gradient(180deg,#BAE6FD,#F0F9FF)}
.t{width:360px;height:360px;filter:drop-shadow(0 30px 40px rgba(12,74,110,.25))}
.w{font-family:B;font-size:150px;letter-spacing:-4px;color:#0C2340;line-height:1}.w span{color:#0284C7}
.s{font-family:D;font-size:34px;color:#334E68}</style></head><body>
<div class="t">${LOGO_SVG.replace('width="1024" height="1024"', 'width="360" height="360"')}</div>
<div class="w">zyna<span>live</span></div><div class="s">Go live. Make friends. Support the hosts you love.</div></body></html>`);
await page.waitForTimeout(300);
await page.screenshot({ path: 'public/og-image.png' });
console.log('wrote public/og-image.png');
writeFileSync('assets/logo-mark.svg', `<!-- Zynalive "Ring Z" logo (master, owner's pick B · Teal → blue, 7 Nov 2026). All logo PNGs are rendered from scripts/make-logo.mjs. -->\n${LOGO_SVG}\n`);
await browser.close();
