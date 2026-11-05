import { readdirSync, readFileSync, statSync } from 'fs';
import { join } from 'path';

// Supabase query builders only send the request when awaited or .then()'d, so `void supabase.x(...)`
// on its own silently does nothing (5 Nov 2026: profile visits, DM read receipts and the language
// were never saved). Every fire-and-forget call must end in .then(...).
function files(dir: string): string[] {
  return readdirSync(dir).flatMap((f) => {
    const p = join(dir, f);
    if (statSync(p).isDirectory()) return f === '__tests__' ? [] : files(p);
    return /\.tsx?$/.test(f) ? [p] : [];
  });
}

it('every `void supabase…` call actually runs', () => {
  const bad: string[] = [];
  for (const file of files(join(__dirname, '..', '..'))) {
    const src = readFileSync(file, 'utf8');
    for (const m of src.matchAll(/void\s+supabase\s*\.(?:rpc|from)\(/g)) {
      const stmt = src.slice(m.index, src.indexOf(';', m.index));
      if (!stmt.includes('.then(')) bad.push(`${file.split('/src/')[1]}: ${stmt.split('\n')[0].trim()}`);
    }
  }
  expect(bad).toEqual([]);
});
