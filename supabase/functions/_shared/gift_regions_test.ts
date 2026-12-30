// deno test supabase/functions/_shared/gift_regions_test.ts
import { giftsForViewer } from './gift_regions.ts';

function assertEquals(actual: unknown, expected: unknown) {
  const a = JSON.stringify(actual), e = JSON.stringify(expected);
  if (a !== e) throw new Error(`expected ${e}, got ${a}`);
}

const gifts = [{ id: 1, regions: null }, { id: 2, regions: ['PK'] }, { id: 3, regions: ['IN', 'BD'] }];

Deno.test('giftsForViewer keeps worldwide gifts and the viewer region only', async () => {
  assertEquals((await giftsForViewer(gifts, async () => 'PK')).map((g) => g.id), [1, 2]);
  assertEquals((await giftsForViewer(gifts, async () => 'GLOBAL')).map((g) => g.id), [1]);
});

Deno.test('giftsForViewer does not look up the region when nothing is limited', async () => {
  let asked = false;
  await giftsForViewer([{ regions: null }], async () => { asked = true; return 'PK'; });
  assertEquals(asked, false);
});
