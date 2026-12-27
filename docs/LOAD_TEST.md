# Load test

`supabase/tests/load/run.sh` starts a throwaway Postgres with every migration, seeds viewers with
coins, live hosts (through the real `go_live`) and follows, then uses `pgbench` to send many
concurrent users through the busiest paths with row-level security on, as signed-in users.

```bash
su postgres -s /bin/bash -c "cd /tmp && bash supabase/tests/load/run.sh"        # defaults
su postgres -s /bin/bash -c "cd /tmp && USERS=20000 HOSTS=500 CLIENTS=100 DURATION=60 bash supabase/tests/load/run.sh"
```

Scenarios: Home/Party feed (top 200 live rooms + who you follow), a gift to a random host, every gift
to one host (a viral PK battle), live chat, and a 70/20/10 feed/chat/gift mix. Afterwards it checks
the money: every coin viewers lost is a recorded gift and no wallet is negative (the run fails otherwise).

It measures the **database only**. It does not include the phone-to-server network (the project is in
us-east-1, ~250 ms each way from Pakistan), PostgREST, Supabase Realtime fan-out, Edge Functions or
LiveKit video.

## Results — 2026-10-10

4-core / 16 GB container, Postgres 16, 5,000 viewers, 300 live hosts, 50 concurrent users, 30 s each.

| Scenario | Requests/s | p50 | p95 | p99 | Errors |
|---|---:|---:|---:|---:|---:|
| Home feed (200 live rooms) | 1,817 | 25 ms | 53 ms | 68 ms | 0 |
| Send gift (random host) | 2,046 | 22 ms | 42 ms | 75 ms | 0 |
| **Send gift (all to one host)** | **234** | **166 ms** | **561 ms** | **822 ms** | 0 |
| Live chat | 3,243 | 14 ms | 29 ms | 39 ms | spam limit only* |
| Mixed 70/20/10 | 1,979 | 23 ms | 49 ms | 64 ms | spam limit only* |

\* Each simulated user sends far faster than a person, so the anti-spam rule (5 messages per 10 s)
refuses most chat: that is the rule working, and each refusal is still a full database round trip.

Money check passed: 74,520 gifts; coins spent by viewers = coins in gifts; no negative wallets.

## After the hot-row fix — 2026-10-10

Same machine and settings, with `20261010010000_gift_hot_rows.sql`:

| Scenario | Requests/s | p50 | p95 | p99 | Errors |
|---|---:|---:|---:|---:|---:|
| Home feed (200 live rooms) | 1,897 | 24 ms | 52 ms | 67 ms | 0 |
| Send gift (random host) | 1,732 | 26 ms | 52 ms | 85 ms | 0 |
| **Send gift (all to one host)** | **1,672** | **26 ms** | **54 ms** | **134 ms** | 0 |
| Live chat | 2,914 | 16 ms | 32 ms | 43 ms | spam limit only* |
| Mixed 70/20/10 | 1,703 | 26 ms | 58 ms | 78 ms | spam limit only* |

Gifts to one host went from 234/s to 1,672/s (p95 561 ms → 54 ms). Gifts spread across hosts cost
a little more per gift (one extra insert and delete), 2,046/s → 1,732/s. Money check passed after
107,301 gifts: viewers' spent coins = coins in gifts, host earnings = host shares, stream totals =
coins gifted, no negative wallets.

## Indexes — 2026-10-10

`20261010020000_indexes.sql` adds 21 indexes. `EXPLAIN=1 supabase/tests/load/run.sh` prints the check:
the AI coach's per-stream chat count over 72,813 messages took 5.9 ms with a full scan and 0.06 ms
with `messages_stream_idx` (it grows with the table). Load test afterwards: feed 1,978/s, gifts
1,798/s (one host 1,787/s), chat 3,020/s — no slower than before the indexes.

## Caching — 2026-10-10

Rankings (weekly top gifters, ~117k gifts in the week): computed from the gifts every time, 22
requests/s with a 2 s median; through the 60 s shared cache (`20261010030000_rankings_cache.sql`),
13,244 requests/s at 2.7 ms (p99 9 ms). Other scenarios unchanged.

## Full-size run — 2026-10-10 (step 3)

20,000 viewers, 500 live hosts, a live PK battle (h1 vs h2), 50 concurrent users, 20 s each, then
the realistic mix (55% feed, 15% chat, 12% join/leave, 8% gifts, 4% DMs, 3% follows, 2% rankings,
1% PK gifts) stepped up from 25 to 400 concurrent users. Same 4-core container.

```bash
su postgres -s /bin/bash -c "cd /tmp && USERS=20000 HOSTS=500 CLIENTS=50 DURATION=20 RAMP='25 50 100 200 400' bash supabase/tests/load/run.sh"
```

| Scenario | Requests/s | p50 | p95 | p99 |
|---|---:|---:|---:|---:|
| Home feed | 1,474 | 31 ms | 65 ms | 85 ms |
| Gift, random host | 1,817 | 25 ms | 51 ms | 70 ms |
| Gift, one host | 1,856 | 24 ms | 49 ms | 67 ms |
| Gifts during a live PK battle | 1,769 | 26 ms | 53 ms | 71 ms |
| Live chat | 2,625 | 18 ms | 33 ms | 44 ms |
| Rankings (cached) | 12,577 | 3 ms | 7 ms | 10 ms |
| Join/leave, random rooms | 5,706 | 8 ms | 15 ms | 21 ms |
| **Join/leave, one viral live** | **7,185** (was 459) | **6 ms** (was 71) | **13 ms** (was 340) | **17 ms** (was 546) |
| Direct messages | 4,133 | 11 ms | 21 ms | 27 ms |
| Follow / unfollow | 7,365 | 6 ms | 14 ms | 20 ms |
| Realistic mix | 1,681 | 27 ms | 59 ms | 82 ms |

Step-up (realistic mix):

| Concurrent users | Requests/s | p50 | p95 | p99 |
|---:|---:|---:|---:|---:|
| 25 | 1,649 | 14 ms | 31 ms | 42 ms |
| 50 | 1,792 | 25 ms | 54 ms | 73 ms |
| 100 | 1,634 | 53 ms | 125 ms | 169 ms |
| 200 | 1,408 | 118 ms | 292 ms | 457 ms |
| 400 | 1,205 | 281 ms | 622 ms | 1,090 ms |

- **Capacity:** this 4-core database peaks at ~1,800 requests/s with ~25–50 requests in flight; past
  that, requests queue (latency doubles with each doubling) and throughput slowly falls. Clients
  must reach Postgres through pooling (PostgREST/Supavisor do this) so in-flight queries stay near
  the core count. Real users pause between actions: at one request every ~5 s per active user,
  1,800/s is roughly 9,000 people actively using the app at once on this size of machine; the
  hosted compute size sets the real figure.
- **Viral lives fixed** (`20261010040000_viewer_event_hot_rows.sql`): every LiveKit join/leave rewrote
  the room's viewer count and the stream's peak. The count is now written only when it changes and
  skipped while another event holds the row (LiveKit sends the full count every time); the peak only
  when it rises.
- Money checks after 125k+ gifts: viewers' coins = gifts, host earnings = host shares, stream totals
  = coins gifted, PK score = gifts per side (59,351 : 22,902), no negative wallets.
- Not covered here: network from Pakistan, PostgREST/Realtime fan-out (every viewer-count change is
  broadcast to subscribed clients), LiveKit video. Next: run against a staging Supabase project.

## Findings (before the fix)

- **One popular host is the bottleneck.** Every gift to a host updates the same two rows (that host's
  `creator_earnings` balance and the live `streams` coin total) inside the gift transaction, so
  simultaneous gifts to one host wait for each other: ~230 gifts/s and up to ~0.8 s per gift at 50
  concurrent gifters. Gifts spread across hosts don't contend (2,000/s). Fixed in
  `20261010010000_gift_hot_rows.sql` (tallies folded with `SKIP LOCKED`; see `docs/ECONOMY.md`).
- Feed, random gifts and chat are comfortably fast at this size on 4 cores; the hosted project's
  compute size decides the real ceiling. Run against a staging project before launch events.

## Re-run after the Home-feed fix — 2026-12-27

Same harness, default settings (5,000 viewers, 300 hosts, 50 concurrent users, 30 s each), after
replacing Home's three unfiltered realtime subscriptions with one broadcast topic
(`20261227030000_home_feed_broadcast.sql`), adding the 13 missing FK indexes
(`20261227040000_missing_fk_indexes.sql`), and caching the gift catalog. Also fixed `gift.sql`
itself: it picked a hardcoded gift id in 1–5, but ids 2 and 4 were deactivated 19 Nov, so ~40% of
simulated sends failed with `invalid_gift` on the first re-run -- a stale test assumption, not a
database problem; fixed to pick a random *active* gift.

| Scenario | Requests/s | p50 | p95 | p99 | Errors |
|---|---:|---:|---:|---:|---:|
| Home feed (200 live rooms) | 2,805 | 16 ms | 34 ms | 44 ms | 0 |
| Send gift (random host) | 1,603 | 28 ms | 58 ms | 78 ms | 0 |
| Send gift (all to one host) | 2,450 | 18 ms | 39 ms | 53 ms | 0 |
| Live chat | 5,505 | 8 ms | 19 ms | 26 ms | spam limit only* |
| Mixed 70/20/10 | 2,670 | 17 ms | 35 ms | 46 ms | spam limit only* |
| Rankings (cached) | 16,586 | 2 ms | 6 ms | 10 ms | 0 |
| Join/leave, random rooms | 3,421 | 12 ms | 39 ms | 60 ms | 0 |
| Join/leave, one viral live | 2,622 | 18 ms | 35 ms | 49 ms | 0 |
| Gifts during a live PK battle | 2,296 | 20 ms | 42 ms | 57 ms | 0 |
| Direct messages | 3,881 | 10 ms | 25 ms | 48 ms | spam limit only* |
| Follow / unfollow | 10,464 | 4 ms | 12 ms | 17 ms | 0 |
| Realistic mix | 2,330 | 20 ms | 41 ms | 54 ms | spam limit only* |

\* Same anti-spam rule as every earlier run — expected, not a bug.

In line with every earlier run on this machine (no regression, no improvement either, since this
harness measures the database only and the Home-feed fix's actual saving is in Realtime's WAL
fan-out, which this harness doesn't exercise -- see "What this doesn't measure" below). Money
checks passed: 275,462,589 coins spent by viewers = coins in gifts, host earnings = host shares,
stream totals = coins gifted, PK score matches gifts per side, no negative wallets.

**What this doesn't measure:** the actual motivation for the Home-feed fix. Supabase's production
`pg_stat_statements` showed Realtime's WAL-decode query at 55% of all database time with only a
few dozen rows in the live tables -- a per-connected-client cost from Home's old unfiltered
`gifts`/`streams`/`rooms` subscriptions, not from query volume this harness can reproduce locally
(it talks to Postgres directly, skipping Realtime entirely). Confirming the fix's real effect needs
a staging Supabase project with Realtime in front of it, not this harness. The local
`realtime.send()` stub this harness runs against is a no-op (`select 1`) standing in for the real
Realtime server, so these numbers also don't include whatever that call actually costs in
production, and a stub that silently succeeds would hide a permissions error inside the same
transaction as `send_gift` -- worth re-running once there's a staging project to point at instead.

**Also found while running "everything" tonight:**
- `apps/api` (the planned NestJS migration target, not yet live) failed to build with 48
  TypeScript errors, all tracing back to a Prisma client that had never been generated for a
  fresh `npm install`. Fixed by generating it in `apps/api`'s own `prebuild` script, which always
  runs after `packages/database`'s schema is in place (a `packages/database` `postinstall` was
  tried first and reverted -- it broke `apps/api/Dockerfile`, where `npm ci` runs before that
  package's files, schema included, are copied in).
- The Home-feed broadcast topic (`20261227030000_home_feed_broadcast.sql`) was public
  (`realtime.send(..., false)`), which only controls who may *subscribe* -- it does nothing to
  stop a client calling `channel.send()` directly on that same topic from the client SDK, and
  Supabase's own docs are explicit that `private` "doesn't control who can read messages from the
  database" either way. A forged `stream_started` broadcast would have made every open Home
  screen refetch roughly every 1.5 seconds -- reopening the exact database load this migration
  exists to close. Fixed: the channel is now private, with a receive-only RLS policy on
  `realtime.messages` (no insert policy, so only the trigger functions can publish).
