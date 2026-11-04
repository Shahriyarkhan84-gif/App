// Writes src/lib/licences.json: every package the app ships (production dependencies and what they
// pull in), with its version and licence, for Settings → About → Open-source licences.
// Run after adding or updating packages: npm run licences   (docs/legal/14-open-source-licences.md)
import fs from 'node:fs';
import path from 'node:path';

const root = process.cwd();
const read = (p) => JSON.parse(fs.readFileSync(p, 'utf8'));
const licenceOf = (d) => {
  let l = d.license ?? (Array.isArray(d.licenses) ? d.licenses[0] : undefined);
  if (l && typeof l === 'object') l = l.type;
  return typeof l === 'string' && l ? l : 'See package';
};

// Find a package the way Node does: nearest node_modules walking up from the dependent.
function locate(name, fromDir) {
  let dir = fromDir;
  for (;;) {
    const p = path.join(dir, 'node_modules', name, 'package.json');
    if (fs.existsSync(p)) return p;
    const up = path.dirname(dir);
    if (up === dir) return null;
    dir = up;
  }
}

const out = new Map();
const queue = Object.keys(read('package.json').dependencies ?? {}).map((n) => [n, root]);
while (queue.length) {
  const [name, from] = queue.pop();
  const pj = locate(name, from);
  if (!pj) continue;
  const d = read(pj);
  const key = `${d.name}@${d.version}`;
  if (out.has(key) || !d.name || d.name.startsWith('@zynalive/')) continue;
  out.set(key, { name: d.name, version: d.version, licence: licenceOf(d) });
  for (const dep of Object.keys(d.dependencies ?? {})) queue.push([dep, path.dirname(pj)]);
}
const list = [...out.values()].sort((a, b) => a.name.localeCompare(b.name));
fs.writeFileSync('src/lib/licences.json', `${JSON.stringify(list)}\n`);
console.log(`licences: ${list.length} packages`);
