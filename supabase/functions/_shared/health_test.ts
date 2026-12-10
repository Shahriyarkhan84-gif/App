import { assertEquals } from 'jsr:@std/assert@1';

import { alertHtml, shouldAlert, staleRooms, summarize, weeklyStats } from './health.ts';

Deno.test('summarize: ok only when every check passes', () => {
  assertEquals(summarize([{ name: 'api', ok: true, ms: 5 }, { name: 'live', ok: false, ms: 9 }]), { ok: false, failed: ['live'] });
  assertEquals(summarize([{ name: 'api', ok: true, ms: 5 }]).ok, true);
});

Deno.test('shouldAlert: on breaking, on recovery, then hourly while still down', () => {
  assertEquals(shouldAlert(true, false, 0), 'down');
  assertEquals(shouldAlert(null, false, 0), 'down');
  assertEquals(shouldAlert(false, true, 3), 'recovered');
  assertEquals(shouldAlert(false, false, 5), null);
  assertEquals(shouldAlert(false, false, 11), 'still_down');
  assertEquals(shouldAlert(true, true, 0), null);
});

Deno.test('staleRooms: only rooms LiveKit lost and that have been quiet past the grace time', () => {
  const now = Date.parse('2026-12-10T12:00:00Z');
  const rooms = [
    { livekit_room: 'a', updated_at: '2026-12-10T11:50:00Z' }, // gone from LiveKit, quiet 10 min → stale
    { livekit_room: 'b', updated_at: '2026-12-10T11:58:00Z' }, // gone but only 2 min → leave it
    { livekit_room: 'c', updated_at: '2026-12-10T11:00:00Z' }, // still in LiveKit → leave it
  ];
  assertEquals(staleRooms(rooms, ['c'], now), ['a']);
});

Deno.test('weeklyStats: uptime, failures by check and fix totals', () => {
  const s = weeklyStats([
    { ok: true, checks: [{ name: 'api', ok: true, ms: 1 }], fixes: { paymentsCredited: 1 } },
    { ok: false, checks: [{ name: 'live', ok: false, ms: 1 }], fixes: { staleRoomsEnded: 2 } },
  ]);
  assertEquals(s.uptimePct, 50);
  assertEquals(s.failures, { live: 1 });
  assertEquals(s.fixes, { paymentsCredited: 1, paymentsFailed: 0, staleRoomsEnded: 2, proposals: 0 });
});

Deno.test('alertHtml escapes details', () => {
  const html = alertHtml('down', [{ name: 'api', ok: false, ms: 3, detail: '<script>' }]);
  assertEquals(html.includes('<script>'), false);
});
