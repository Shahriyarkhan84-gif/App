// After `expo export -p web`: put the marketing website (site/) in front of the app.
// - dist/index.html (the app) becomes dist/app.html, which vercel.json serves for every address
//   the website doesn't own; dist/404.html is the same app for Cloudflare Pages, which has no
//   catch-all rewrite.
// - Each site/pages/<name>.html is wrapped in site/layout.html and written to dist/index.html
//   (home) or dist/<name>/index.html, so /download, /creators, ... are plain static pages.
//   A page starts with front matter (title, description, path, nav) and may hold
//   <!-- head -->…<!-- /head --> and <!-- scripts -->…<!-- /scripts --> blocks.
import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';

import { iosProfile } from './ios-profile.mjs';

const dist = new URL('../dist/', import.meta.url);
const site = new URL('../site/', import.meta.url);
const at = (f) => new URL(f, dist);

if (!existsSync(at('index.html'))) throw new Error('dist/index.html missing: run expo export first');
renameSync(at('index.html'), at('app.html'));
// No zoom in the app (owner, 9 Nov 2026): it should feel like an installed app, so pinch and double-tap
// zoom are off. iPhone Safari ignores the viewport setting, so its pinch gesture is cancelled as well.
{
  const NO_ZOOM = 'width=device-width, initial-scale=1, maximum-scale=1, user-scalable=no, viewport-fit=cover';
  const guard = "<style>html,body{touch-action:pan-x pan-y;-webkit-text-size-adjust:100%}</style>" +
    "<script>for(const e of['gesturestart','gesturechange','gestureend'])document.addEventListener(e,function(v){v.preventDefault()},{passive:false});" +
    "document.addEventListener('touchmove',function(v){if(v.touches.length>1)v.preventDefault()},{passive:false});" +
    "document.addEventListener('wheel',function(v){if(v.ctrlKey)v.preventDefault()},{passive:false});</script>";
  const html = readFileSync(at('app.html'), 'utf8');
  const out = html.replace(/<meta name="viewport"[^>]*>/, `<meta name="viewport" content="${NO_ZOOM}" />`).replace('</head>', `${guard}</head>`);
  if (out === html || !out.includes(NO_ZOOM)) throw new Error('app.html: could not switch zoom off (viewport tag not found)');
  writeFileSync(at('app.html'), out);
}
// Speed (owner, 21 Nov 2026: "1 second to load a page"): open the connections to the sign-in service
// (Clerk) and the database (Supabase) while the app's code is still downloading, so the first requests
// don't wait for DNS + TLS (a few hundred ms on mobile networks).
{
  const origins = new Set();
  const supa = (process.env.EXPO_PUBLIC_SUPABASE_URL ?? '').trim();
  if (supa) origins.add(new URL(supa).origin);
  // A Clerk publishable key is pk_(test|live)_ + base64("<frontend api host>$").
  const pk = (process.env.EXPO_PUBLIC_CLERK_PUBLISHABLE_KEY ?? '').trim();
  const m = pk.match(/^pk_(?:test|live)_(.+)$/);
  if (m) {
    const host = Buffer.from(m[1], 'base64').toString('utf8').replace(/\$$/, '');
    if (/^[a-z0-9.-]+$/i.test(host)) origins.add(`https://${host}`);
  }
  if (origins.size) {
    const hints = [...origins].map((o) => `<link rel="preconnect" href="${o}" crossorigin />`).join('');
    const html = readFileSync(at('app.html'), 'utf8');
    writeFileSync(at('app.html'), html.replace('<head>', `<head>${hints}`));
  }
}
// Instant loading screen (owner's coral/sunset pick, 18 Dec 2026, Figma "Zynalive — Logo & Loading
// Screen (3 options)", Option A): plain HTML and CSS inside #root, so it shows at once while the app's
// code downloads. The Z mark on cream, "ZYNALIVE", the tagline "It's Time To enjoy" and a coral
// "Loading...". React replaces it with the same design (LaunchScreen) when the app starts. The picture
// is a small inlined copy (assets/web-splash/loading-ring.webp).
{
  const ring = `data:image/webp;base64,${readFileSync(new URL('../assets/web-splash/loading-ring.webp', import.meta.url)).toString('base64')}`;
  const splash =
    '<div id="zl-splash" style="position:fixed;inset:0;background:#FFF5F1;display:flex;flex-direction:column;align-items:center;justify-content:center;font-family:system-ui,-apple-system,Segoe UI,Roboto,sans-serif">' +
    `<img src="${ring}" width="220" height="220" alt="" style="animation:zlp 1.1s ease-in-out infinite alternate" />` +
    '<div style="margin-top:18px;padding-left:9px;font-size:22px;font-weight:500;letter-spacing:9px;color:#E11D5A">ZYNALIVE</div>' +
    '<div style="margin-top:6px;font-size:14px;font-weight:500;color:#2A1410;opacity:.75">It&#39;s Time To enjoy</div>' +
    '<div style="margin-top:14px;font-size:13px;letter-spacing:2px;color:#E11D5A;animation:zlb 1.1s ease-in-out infinite alternate">Loading...</div>' +
    '<style>@keyframes zlp{to{transform:scale(1.035)}}@keyframes zlb{from{opacity:.45}}' +
    '@media (prefers-reduced-motion:reduce){#zl-splash *{animation:none!important}}html,body{background:#FFF5F1}</style></div>';
  const html = readFileSync(at('app.html'), 'utf8');
  const out = html.replace('<div id="root"></div>', `<div id="root">${splash}</div>`);
  if (out === html) throw new Error('app.html: root element not found for the instant loading screen');
  writeFileSync(at('app.html'), out);
}
copyFileSync(at('app.html'), at('404.html'));
copyFileSync(new URL('site.css', site), at('site.css'));

const layout = readFileSync(new URL('layout.html', site), 'utf8');
const escape = (s) => s.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');
const block = (body, name) => {
  const m = body.match(new RegExp(`<!-- ${name} -->([\\s\\S]*?)<!-- /${name} -->\\n?`));
  return m ? [m[1].trim(), body.replace(m[0], '')] : ['', body];
};

const pages = readdirSync(new URL('pages/', site))
  .filter((f) => f.endsWith('.html'))
  .map((file) => {
    const raw = readFileSync(new URL(`pages/${file}`, site), 'utf8');
    const fm = raw.match(/^---\n([\s\S]*?)\n---\n/);
    if (!fm) throw new Error(`site/pages/${file}: missing front matter`);
    const meta = Object.fromEntries(fm[1].split('\n').map((l) => [l.slice(0, l.indexOf(':')).trim(), l.slice(l.indexOf(':') + 1).trim()]));
    for (const key of ['title', 'description', 'path', 'nav']) if (!meta[key]) throw new Error(`site/pages/${file}: missing ${key}`);
    let body = raw.slice(fm[0].length);
    let head, scripts;
    [head, body] = block(body, 'head');
    [scripts, body] = block(body, 'scripts');
    return { ...meta, head, scripts, main: body.trim() };
  });

// Header order: Home is the wordmark, the rest are links.
const ORDER = ['Download', 'Creators', 'Agencies', 'Safety', 'About'];
const linked = ORDER.map((n) => pages.find((p) => p.nav === n)).filter(Boolean);

for (const page of pages) {
  const current = (p) => (p.path === page.path ? ' aria-current="page"' : '');
  const nav = linked.map((p) => `<a class="link" href="${p.path}"${current(p)}>${p.nav}</a>`).join('\n      ');
  const menu = [{ path: '/', nav: 'Home' }, ...linked].map((p) => `<li><a href="${p.path}"${current(p)}>${p.nav}</a></li>`).join('');
  const values = { title: escape(page.title), description: escape(page.description), path: page.path, head: page.head, scripts: page.scripts, nav, menu, main: page.main };
  const html = layout.replace(/\{\{(\w+)\}\}/g, (_, k) => {
    if (!(k in values)) throw new Error(`site/layout.html: unknown {{${k}}}`);
    return values[k];
  });
  const out = page.path === '/' ? 'index.html' : `${page.path.slice(1)}/index.html`;
  if (out !== 'index.html') mkdirSync(at(page.path.slice(1)), { recursive: true });
  writeFileSync(at(out), html);
}

// The Supabase address isn't written in the repository: pages that call it say %SUPABASE_URL%,
// filled in here from the build's EXPO_PUBLIC_SUPABASE_URL (set in Vercel).
const supabaseUrl = (process.env.EXPO_PUBLIC_SUPABASE_URL ?? '').replace(/\/$/, '');
if (!supabaseUrl) console.warn('EXPO_PUBLIC_SUPABASE_URL is not set: /pay and /download will not reach the server.');
for (const f of ['pay/index.html', 'download/index.html', 'recharge/index.html']) {
  if (!existsSync(at(f))) continue;
  writeFileSync(at(f), readFileSync(at(f), 'utf8').replaceAll('%SUPABASE_URL%', supabaseUrl));
}

// iPhone install profile (Settings → Install on iPhone), for the brand being built.
const brandDir = new URL(`../brands/${process.env.BRAND || 'zynalive'}/`, import.meta.url);
const brand = JSON.parse(readFileSync(new URL('brand.json', brandDir), 'utf8'));
const icon = readFileSync(new URL(brand.assets.icon.replace(/^\.\//, '../../'), brandDir));
writeFileSync(at('ios.mobileconfig'), iosProfile(brand, icon));

console.log(`Website: ${pages.map((p) => p.path).join(', ')}. App at every other path (dist/app.html, dist/404.html). iPhone profile: /ios.mobileconfig.`);
