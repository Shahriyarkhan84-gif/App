import type { Metadata } from 'next';

import { fetchLiveRooms } from '@/lib/api';

export const metadata: Metadata = {
  title: 'Zynalive — Go live. Get paid.',
  description:
    'Zynalive is the live platform where every gift goes straight to the host. Go live, meet people in real time, and cash out to Easypaisa, JazzCash or your bank.',
};

/** Static "live" cards for the hero's arched carousel — a design motif (the repeating shape of
 * the product's own live cards), not real user data. The functional "Live now" section below
 * renders actual rooms from fetchLiveRooms(). */
const SHELF_HOSTS = [
  { name: 'Ayesha', tag: '@zyna_ayesha', viewers: '2.1k' },
  { name: 'Bilal', tag: '@bilal_live', viewers: '640' },
  { name: 'Hira', tag: '@hira_hh', viewers: '1.4k' },
  { name: 'Usman', tag: '@usman_u', viewers: '310' },
  { name: 'Sana', tag: '@sana_s', viewers: '3.6k' },
  { name: 'Faraz', tag: '@faraz_fz', viewers: '980' },
  { name: 'Mahnoor', tag: '@noor_mh', viewers: '1.1k' },
  { name: 'Danish', tag: '@danish_d', viewers: '420' },
  { name: 'Zara', tag: '@zara_z', viewers: '2.8k' },
  { name: 'Kamran', tag: '@kamran_k', viewers: '770' },
];

// A shallow arc: cards near the centre sit upright and tall; cards toward the edges rotate
// outward, drop slightly and shrink — the reference's "inside of a cylinder" feel, done with a
// fixed per-card transform instead of live scroll-position geometry.
function shelfTransform(index: number, total: number) {
  const center = (total - 1) / 2;
  const d = (index - center) / center; // -1 .. 1
  const rotate = d * 10; // degrees
  const translateY = Math.abs(d) * 22; // px, edges drop
  const scale = 1 - Math.abs(d) * 0.12;
  return `rotate(${rotate.toFixed(2)}deg) translateY(${translateY.toFixed(1)}px) scale(${scale.toFixed(3)})`;
}

export default async function HomePage() {
  const rooms = await fetchLiveRooms();
  const shelf = [...SHELF_HOSTS, ...SHELF_HOSTS]; // doubled for a seamless marquee loop

  return (
    <main className="overflow-x-clip">
      {/* Nav */}
      <header className="sticky top-0 z-20 border-b border-border/60 bg-bg/80 backdrop-blur">
        <div className="mx-auto flex max-w-6xl items-center justify-between px-6 py-4">
          <a href="#top" className="text-lg font-extrabold tracking-tight">
            zyna<span className="text-primary">live</span>
          </a>
          <nav className="hidden items-center gap-8 text-sm text-muted sm:flex">
            <a href="#live-now" className="transition-colors hover:text-text">
              Explore
            </a>
            <a href="#how-it-works" className="transition-colors hover:text-text">
              Hosts
            </a>
            <a href="https://zynalive.com/sign-in" className="transition-colors hover:text-text">
              Sign in
            </a>
          </nav>
          <a
            href="https://zynalive.com/downloadapk"
            className="rounded-full bg-primary px-5 py-2 text-sm font-semibold text-black transition-transform hover:scale-[1.03] active:scale-[0.97]"
          >
            Get the app
          </a>
        </div>
      </header>

      {/* Hero */}
      <section id="top" className="relative px-6 pb-20 pt-16 sm:pt-24">
        {/* Ambient light only — not the visual itself (craft.md: no glow orbs as the design) */}
        <div
          aria-hidden
          className="pointer-events-none absolute inset-x-0 top-0 -z-10 h-[520px]"
          style={{ background: 'radial-gradient(ellipse 60% 50% at 50% 0%, rgba(255,122,26,0.08), transparent 70%)' }}
        />

        <div className="mx-auto flex max-w-3xl flex-col items-center text-center">
          <span className="enter-in rounded-full border border-border bg-surface px-4 py-1.5 text-xs font-medium text-muted" style={{ animationDelay: '0s' }}>
            Every gift, 100% to the host
          </span>
          <h1 className="enter-in mt-6 text-[clamp(2.25rem,6vw,4rem)] font-extrabold leading-[1.05] tracking-tight" style={{ animationDelay: '0.12s' }}>
            Go live.
            <br />
            <span className="text-primary">Get paid, not just watched.</span>
          </h1>
          <p className="enter-in mt-6 max-w-xl text-balance text-base text-muted sm:text-lg" style={{ animationDelay: '0.26s' }}>
            Real people, real moments, live together. Viewers send gifts in real time — hosts cash
            out to Easypaisa, JazzCash or their bank.
          </p>
          <div className="enter-in mt-8 flex flex-wrap items-center justify-center gap-3" style={{ animationDelay: '0.38s' }}>
            <a
              href="#live-now"
              className="rounded-full bg-primary px-7 py-3 text-sm font-semibold text-black transition-transform hover:scale-[1.03] active:scale-[0.97]"
            >
              Watch live now
            </a>
            <a
              href="https://zynalive.com/sign-up"
              className="rounded-full border border-border bg-surface px-7 py-3 text-sm font-semibold text-text transition-colors hover:border-primary/50"
            >
              Become a host
            </a>
          </div>
        </div>

        {/* Signature: an arched, auto-scrolling shelf of live-style cards */}
        <div
          className="enter-in group relative mt-16 h-[280px] [mask-image:linear-gradient(to_right,transparent,black_8%,black_92%,transparent)] sm:h-[320px]"
          style={{ animationDelay: '0.5s' }}
        >
          <div className="shelf-track flex h-full w-max items-center gap-4 px-6">
            {shelf.map((host, i) => (
              <div
                key={`${host.tag}-${i}`}
                style={{ transform: shelfTransform(i % SHELF_HOSTS.length, SHELF_HOSTS.length) }}
                className="relative h-[220px] w-[150px] shrink-0 overflow-hidden rounded-2xl border border-border bg-gradient-to-br from-[#3a1d05] via-[#5a2c08] to-[#8a4a12] shadow-[0_8px_24px_rgba(0,0,0,0.35)] sm:h-[260px] sm:w-[170px]"
              >
                <div className="absolute left-2 top-2 flex items-center gap-1 rounded-md bg-black/60 px-2 py-0.5 text-[10px] font-bold tracking-wide text-primary">
                  <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-primary" aria-hidden />
                  LIVE
                </div>
                <div className="absolute right-2 top-2 rounded-md bg-black/50 px-2 py-0.5 text-[10px] text-white/80">
                  {host.viewers}
                </div>
                <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/85 to-transparent p-3">
                  <div className="text-sm font-bold">{host.name}</div>
                  <div className="text-[11px] text-white/60">{host.tag}</div>
                </div>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* How it works */}
      <section id="how-it-works" className="border-t border-border px-6 py-20">
        <div className="mx-auto max-w-6xl">
          <h2 className="text-2xl font-extrabold tracking-tight sm:text-3xl">Two sides, one room.</h2>
          <div className="mt-10 grid gap-4 sm:grid-cols-2">
            <div className="rounded-2xl border border-border bg-surface p-6">
              <div className="text-xs font-semibold uppercase tracking-wide text-primary">For viewers</div>
              <ul className="mt-4 space-y-3 text-sm text-muted">
                <li>Watch real people go live, right now — no schedule, no subscription.</li>
                <li>Send a gift and the host sees it land, instantly, in the room.</li>
                <li>Chat, join party seats, or just watch. Report and block tools keep rooms safe.</li>
              </ul>
            </div>
            <div className="rounded-2xl border border-border bg-surface p-6">
              <div className="text-xs font-semibold uppercase tracking-wide text-primary">For hosts</div>
              <ul className="mt-4 space-y-3 text-sm text-muted">
                <li>Go live from your phone. Every gift you receive is 100% yours to withdraw.</li>
                <li>Cash out to Easypaisa, JazzCash or a bank account once you&apos;re verified.</li>
                <li>Join an agency for support and coaching, or go independent — your call.</li>
              </ul>
            </div>
          </div>
        </div>
      </section>

      {/* Live now — the real, functional room list */}
      <section id="live-now" className="border-t border-border px-6 py-20">
        <div className="mx-auto max-w-6xl">
          <h2 className="text-2xl font-extrabold tracking-tight sm:text-3xl">Live now</h2>
          <div className="mt-8 grid grid-cols-2 gap-4 sm:grid-cols-3 md:grid-cols-4">
            {rooms.length === 0 && (
              <p className="col-span-full rounded-2xl border border-dashed border-border bg-surface/50 p-8 text-center text-muted">
                No one is live right now — be the first.
              </p>
            )}
            {rooms.map((room) => (
              <a
                key={room.id}
                href={`https://zynalive.com/live/${room.id}`}
                className="group relative aspect-[3/4] overflow-hidden rounded-xl border border-border bg-gradient-to-br from-[#3a1d05] via-[#5a2c08] to-[#8a4a12] transition-transform hover:scale-[1.02]"
              >
                <div className="absolute left-2 top-2 flex items-center gap-1 rounded-md bg-black/60 px-2 py-0.5 text-[10px] font-bold text-primary">
                  <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-primary" aria-hidden />
                  LIVE
                </div>
                <div className="absolute right-2 top-2 rounded-md bg-black/50 px-2 py-0.5 text-[10px]">{room.viewerCount}</div>
                <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/85 to-transparent p-3 text-sm font-bold">
                  {room.host.user.displayName ?? room.host.user.username ?? 'Host'}
                </div>
              </a>
            ))}
          </div>
        </div>
      </section>

      <footer className="border-t border-border px-6 py-10">
        <div className="mx-auto flex max-w-6xl flex-col items-center justify-between gap-4 text-xs text-muted sm:flex-row">
          <span>© {new Date().getFullYear()} Zynalive. For adults 18 and over.</span>
          <div className="flex items-center gap-2">
            <span aria-hidden>·</span>
            <a href="https://zynalive.com/downloadapk" className="transition-colors hover:text-text">
              Download the app
            </a>
          </div>
        </div>
      </footer>

      <style>{`
        @keyframes shelf-scroll {
          from { transform: translateX(0); }
          to { transform: translateX(-50%); }
        }
        .shelf-track {
          animation: shelf-scroll 32s linear infinite;
        }
        .group:hover .shelf-track {
          animation-play-state: paused;
        }
        @keyframes enter-in {
          from { opacity: 0; transform: translateY(24px); }
          to { opacity: 1; transform: translateY(0); }
        }
        .enter-in {
          opacity: 0;
          animation: enter-in 0.8s cubic-bezier(0.22, 1, 0.36, 1) forwards;
        }
        @media (prefers-reduced-motion: reduce) {
          .shelf-track {
            animation: none;
          }
          .enter-in {
            opacity: 1;
            animation: none;
            transform: none;
          }
        }
      `}</style>
    </main>
  );
}
