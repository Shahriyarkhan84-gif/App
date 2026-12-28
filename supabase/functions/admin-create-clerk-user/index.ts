// One-off helper, done being used (28 Dec 2026) -- see git history for what it did.
// Please delete this function from the dashboard.
Deno.serve(() => new Response(JSON.stringify({ error: 'gone' }), { status: 410, headers: { 'Content-Type': 'application/json' } }));
