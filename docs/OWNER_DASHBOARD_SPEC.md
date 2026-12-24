# Owner dashboard — target IA (spec, not yet built)

Owner, 18 Dec 2026: the full information architecture for the owner console (h1.zynalive.com,
`/owner` in the app), replacing today's flat 22-tab layout (`AdminConsole.tsx`'s `ADMIN_SECTIONS` +
`OWNER_SECTIONS`) with 14 top-level areas. This is the spec referenced from `docs/REMAINING_WORK.md`
row 5 ("owner/admin platform") and its "Also pending" line ("Web dashboards for ... Owner (14
sections)"). **Nothing below is built from this doc yet** — per `AGENTS.md`'s design rule, the next
step is three Figma options (layout only, not committed to any one visual style) for the owner to
choose from, same process already used for the admin console redesign (`docs/design/admin/`).

## The tree, as given

```
OWNER DASHBOARD
├── 1. Dashboard
│   ├── Live Statistics · Revenue · Online Users · Online Hosts
│   ├── Active Live Rooms · Pending Requests · Alerts · System Health
├── 2. User & Host Management
│   ├── Users · Hosts · Official IDs · Agencies · Resellers · VIP/SVIP
│   ├── Search · View Profile · Edit Profile · Verify ID
│   ├── Approve Host · Suspend · Ban · Unban · Delete
│   ├── Wallet · Devices · Login History · Live History · Activity Logs
├── 3. ID Verification Center
│   ├── Pending · Approved · Rejected · Manual Verification
│   ├── Official Badge · Host Verification
├── 4. Live Management
│   ├── Live Rooms · PK Battles · Audio Rooms · Multi Guest
│   ├── Featured · Trending · Force End Live · Disable Live · Live Analytics
├── 5. Wallet & Finance
│   ├── Diamonds · Coins · Host Earnings · Agency Earnings · Reseller Wallet
│   ├── Top-ups · Withdrawals · Refunds · Transaction Logs · Manual Adjustments
├── 6. Payment Center
│   ├── JazzCash · Easypaisa · Stripe · PayPal · Bank Transfer
│   ├── Payment Requests · Withdrawal Requests · Approve · Reject · Payment Reports
├── 7. Gift Management
│   ├── Gift Library · Categories · Animations · Pricing
│   ├── Combo Gifts · Lucky Gifts · Seasonal Gifts
├── 8. Agency & Reseller
│   ├── Agencies · Resellers · Commission · Diamond Allocation
│   ├── Top-up Requests · Performance · Revenue Reports
├── 9. Moderation
│   ├── Reported Users · Reported Streams · 2-Min Videos · AI Moderation
│   ├── Warning · Suspend · Ban · Appeals
├── 10. Content
│   ├── Banners · Events · Notifications · Announcements · Trending Topics · Stickers
├── 11. Analytics
│   ├── Revenue · Users · Hosts · Agencies · Gifts
│   ├── Live Statistics · Country Analytics · Real-time Charts
├── 12. Customer Support
│   ├── Live Chat · AI Assistant · Tickets · Call Centre · Complaints · Feedback
├── 13. Settings
│   ├── Roles · Permissions · Security · Feature Flags
│   ├── API Keys · Audit Logs · Notifications · Maintenance Mode
└── 14. Infrastructure
    ├── Clerk Authentication · Supabase · Cloudflare Workers · Cloudflare D1 · Cloudflare R2
    ├── GraphQL · Load Balancer · AI Services · Monitoring
```

## What already exists today, per section

Status against the live admin/owner console (`src/components/admin/AdminConsole.tsx`'s
`ADMIN_SECTIONS`/`OWNER_SECTIONS`) and the rest of the app. ✅ built · 🟡 partial, under a different
name or folded into another screen · ⬜ not started.

| # | Section | Status | Notes |
|---|---|---|---|
| 1 | Dashboard | 🟡 | "Briefing" (AI CEO) has live/new-user/retention KPIs and a waiting-on-you count. No dedicated Online Hosts/Alerts/System Health tiles. |
| 2 | User & Host Management | 🟡 | "Users" and "Hosts" exist with search, view/edit, approve host, suspend/ban/unban, wallet. **Missing:** Official IDs as its own view, VIP/SVIP, Devices, Login History, Live History, Activity Logs, Delete. |
| 3 | ID Verification Center | ⬜ | "Host applications" approves/rejects; no pending/approved/rejected queues, manual verification flow or Official Badge screen of its own. |
| 4 | Live Management | 🟡 | "Live rooms" lists what's live. **Missing:** PK Battles/Audio Rooms/Multi Guest as filtered views, Featured/Trending curation, Force End/Disable Live actions, Live Analytics. |
| 5 | Wallet & Finance | 🟡 | "Payments", "Refunds", "Withdrawals" exist. **Missing:** Diamonds vs Coins split, Host/Agency Earnings and Reseller Wallet as their own views, Manual Adjustments. |
| 6 | Payment Center | ⬜ | "Payments" is one generic list; JazzCash/Easypaisa aren't integrated at all (owner's decision, see `REMAINING_WORK.md` #8) — Stripe is the only live gateway. No per-gateway breakdown. |
| 7 | Gift Management | 🟡 | "Gifts" and "Frames" exist (library, pricing). **Missing:** Combo/Lucky/Seasonal gift types and their own catalog sections. |
| 8 | Agency & Reseller | 🟡 | "Agencies" and "Resellers" exist. **Missing:** Commission/Diamond Allocation/Performance/Revenue Reports as dedicated views — this is the same gap `REMAINING_WORK.md` #3 calls "agency web dashboard (9 sections)". |
| 9 | Moderation | 🟡 | "Reports" and "Word filters" exist, plus the moderation action ladder (warn/suspend/ban) on a user's own page. **Missing:** 2-Min Videos review queue, a dedicated AI Moderation view, Appeals. |
| 10 | Content | 🟡 | "Events" exists. **Missing:** Banners, Notifications/Announcements composer, Trending Topics, Stickers. |
| 11 | Analytics | ⬜ | No dedicated analytics tab; KPIs live inside Briefing and PostHog. **Missing:** Country Analytics, Real-time Charts, per-area (gifts/hosts/agencies) breakdowns — matches `REMAINING_WORK.md` #15's "ARPU/LTV/CPA/ROAS dashboards" gap. |
| 12 | Customer Support | 🟡 | "Support" (tickets) exists. **Missing:** Live Chat, AI Assistant, Call Centre, a separate Complaints/Feedback view. |
| 13 | Settings | 🟡 | "Settings", "Admins & staff", "Security & 2FA" exist. **Missing:** Roles/Permissions as their own screen (role changes happen on a user's page today), Feature Flags, API Keys, Maintenance Mode. |
| 14 | Infrastructure | ⬜ | Not in the console at all — this is currently only visible through `docs/HOSTING.md`, `docs/CLOUDFLARE_MIGRATION.md`, `docs/ENVIRONMENT.md` and the Supabase/Vercel/Cloudflare dashboards directly. Would be the first owner-facing view of Clerk/Supabase/Cloudflare/GraphQL/AI-service health in one place. |

## Three layout options (18 Dec 2026) — owner to pick

Built in Figma on the same file and visual skin as the existing admin console
(`docs/design/admin/admin-options-a-c.png`, Option A "Neon command"): same colours, same type, same
card style. Only the **navigation structure** differs — not final visual style, per `AGENTS.md`'s
design rule. All 14 sections appear in every option, with the same sample content (same KPIs, same
"needs your decision" queue) so they're a fair side-by-side comparison.

Figma file: `https://www.figma.com/design/gUWlwa3yNKt4yH2JiY56hI` — page "Owner dashboard: options A-C".

![Owner dashboard layout options A, B, C](design/owner/owner-options-a-c.png)

- **Option A — Grouped sidebar.** A tall left sidebar lists all 14 sections stacked vertically; the
  open one (Dashboard, here) expands in place to show its sub-items indented underneath. Closest to
  how the current admin console already works, just scaled from 22 flat tabs to 14 top-level groups.
- **Option B — Icon rail + context panel.** A narrow icon rail (numbered circles stand in for icons)
  holds all 14 sections in minimal space; clicking one opens its sub-items in a dedicated panel next
  to the rail, leaving the most horizontal room for the main content.
- **Option C — Hub launcher + top tabs.** No left sidebar at all: a slim top tab bar groups the 14
  sections into 6 clusters, and the landing page itself is a grid of 14 cards — one per section, each
  showing its sub-items and a status dot (amber = partly built, grey = not started, matching the table
  above) so the current build status is visible at a glance from the home screen.

No option is recommended here — the owner picks, per `AGENTS.md`. Once chosen, the next step is
building out that option's actual screens against the live data (what each section still needs is in
the table above).

## Compact redesign — Options D, E, F (18 Dec 2026)

Owner asked for something more unique and denser than A/B/C above. Same file, same skin, same three
navigation structures carried over — but noticeably tighter: smaller type and rows, a 6-tile KPI strip
instead of 4, and every section's full sub-item list shown (not just the first two), with a "+N more"
chip where a section has too many to fit (`User & Host Management` has 20; `Infrastructure` has 9).

Page "Owner dashboard: compact options D-F" in the same Figma file:
`https://www.figma.com/design/gUWlwa3yNKt4yH2JiY56hI`.

![Owner dashboard compact layout options D, E, F](design/owner/owner-options-d-f-compact.png)

- **Option D — Compact grouped sidebar.** Same idea as A, denser: 20px nav rows, the open section's
  full sub-item list inline (wrapped two-per-line) instead of truncated.
- **Option E — Icon rail + dense panel.** Same idea as B, denser: a narrower rail, and the context
  panel lists a section's full sub-items as a 2-column grid of small chips instead of 2 lines.
- **Option F — Dense hub grid.** Same idea as C, denser: 7 columns instead of 4, smaller cards, each
  showing up to 7 sub-items plus a "+N more" count — the whole 14-section IA visible on one screen with
  no scrolling.

Still no option recommended — owner picks from A/B/C or D/E/F (or asks for another direction) before
anything gets built.

## Updated sidebar — 20 top-level sections (18 Dec 2026, owner)

Owner gave a revised "ZYNALIVE OWNER PANEL" sidebar list, replacing the 14-section tree at the top of
this doc with 20 top-level items — splitting some groups out on their own (`VIP & SVIP Management`,
`Agency Management` and `Reseller Management` separately, rather than nested under `User & Host
Management` / merged as `Agency & Reseller`) and promoting four items that were sub-items or missing
before into their own top-level sections: `Notifications`, `Security Center`, `Audit Logs`,
`System Monitoring`. This list is now the authoritative sidebar order and labels, verbatim:

```
ZYNALIVE OWNER PANEL
├── Dashboard
├── User & Host Management
├── ID Verification
├── Live Management
├── Wallet Management
├── Payment Center
├── Gift Management
├── VIP & SVIP Management
├── Agency Management
├── Reseller Management
├── Content Management
├── Moderation Center
├── Customer Support
├── Analytics & Reports
├── Notifications
├── Security Center
├── Settings
├── Infrastructure & Services
├── Audit Logs
└── System Monitoring
```

Built as a direct redesign (the owner asked for this sidebar, not another three-way comparison) on the
grouped-sidebar structure already shown in Options A/D, same file and skin, numbered 01–20:

![Owner panel redesign with the updated 20-item sidebar](design/owner/owner-panel-20-sidebar.png)

Page "Owner dashboard: updated sidebar (20 sections)" in the same Figma file:
`https://www.figma.com/design/gUWlwa3yNKt4yH2JiY56hI`.

Not built into the app yet — still a Figma mockup. The gap table near the top of this doc (section
numbers 1–14) predates this list and needs re-mapping to the 20 items above once the owner confirms
this is the final sidebar; flagged in `docs/REMAINING_WORK.md`.

## Wireframe layout — top nav + sidebar + Dashboard widgets (18 Dec 2026, owner)

Owner then gave a full wireframe (top nav bar, sidebar, and the exact widget layout for the Dashboard
page itself), built exactly as drawn:

```
┌──────────────────────────────────────────────────────────────────────────────┐
│ Top Navigation                                                               │
│ Logo | Search | Notifications | Messages | Profile                           │
├───────────────┬──────────────────────────────────────────────────────────────┤
│ Sidebar       │ Dashboard                                                    │
│               │ ┌────────┐ ┌────────┐ ┌────────┐ ┌────────┐                  │
│ Dashboard     │ │Users   │ │Hosts   │ │Revenue │ │Live    │                  │
│ Users         │ └────────┘ └────────┘ └────────┘ └────────┘                  │
│ Hosts         │                                                              │
│ Verification  │ Revenue Chart              Live Activity                     │
│ Live          │                                                              │
│ Wallet        │ Recent Users             Pending Verification                │
│ Payments      │                                                              │
│ Gifts         │ Top Hosts                Recent Withdrawals                  │
│ Agencies      │                                                              │
│ Resellers     │                                                              │
│ Moderation    │                                                              │
│ Analytics     │                                                              │
│ Support       │                                                              │
│ Settings      │                                                              │
└───────────────┴──────────────────────────────────────────────────────────────┘
```

Note: this sidebar (13 items + Dashboard) is shorter than the 20-item list above — it reads as the
owner narrowing back down to a simpler top level (`Verification` instead of `ID Verification`,
`Wallet`/`Payments` instead of `Wallet Management`/`Payment Center`, no separate VIP/SVIP, Agency vs
Reseller still split, no Notifications/Security Center/Audit Logs/System Monitoring rows). Treated as
the newest sidebar draft; not reconciled with the 20-item list yet — needs the owner to confirm which
one is final before the gap table gets re-mapped.

Built with a top nav bar (logo, search box, notification/message icon stand-ins, profile avatar) plus
the exact Dashboard content grid: 4 KPI tiles (Users, Hosts, Revenue, Live), then three two-up widget
rows (Revenue Chart + Live Activity, Recent Users + Pending Verification, Top Hosts + Recent
Withdrawals), each with sample data matching the style used everywhere else in these mockups:

![Owner panel wireframe layout - top nav, sidebar, Dashboard widgets](design/owner/owner-wireframe-layout.png)

Page "Owner dashboard: wireframe layout (top nav + sidebar)" in the same Figma file:
`https://www.figma.com/design/gUWlwa3yNKt4yH2JiY56hI`. Still a mockup — nothing built into the app.

## Management architecture — all four consoles redesigned (18 Dec 2026, owner)

The owner pasted a full management-architecture diagram (Owner → Admin → Agency Owner → Reseller →
Users/Hosts/VIP/SVIP, with a money-flow and permission-hierarchy chart) and asked for owner, admin,
agency and reseller to be remade together with this architecture. This supersedes the single-dashboard
scope above: the wireframe shell (top nav + sidebar + widget grid) chosen two messages earlier now
applies to **all four role consoles**, not just the owner's.

**The owner box in the pasted doc (14 items) is the newest owner sidebar** — it settles the 13-item vs
20-item question left open above (see the two notes right above this section): the owner's instruction
is read as choosing the architecture doc's list as final, with one addition. The doc's owner box leaves
out Reports, Moderation, Gifts, Events and Support — sections the current owner console *already* has
(every admin section, since `AdminConsole.tsx`'s owner variant is every admin section plus two more). To
avoid losing access the console gives today, the owner sidebar keeps an **"Operations" group** underneath
the 14 architecture items, holding what the admin side covers that the architecture box doesn't. Flagged
to the owner as a question, not decided unilaterally — see the "Still open" note below.

### Role → section → existing code map

| Architecture doc item | Existing section / RPC | Status |
|---|---|---|
| System Settings | `SettingsSection` (`AdminConsole.tsx`) | 🟡 partial |
| Revenue & Finance | `BriefingSection` KPIs + `ai_reports` | 🟡 partial |
| Wallet Management | `agency_balance`, `my_reseller_stock`, wallet RPCs | 🟡 partial |
| Payment Gateways | `PaymentsSection` | ✅ done |
| User Management | `UsersSection` | ✅ done |
| Host Management | `HostsSection`, `HostApplicationsSection` | ✅ done |
| Agency Management | `AgenciesSection` | ✅ done |
| Reseller Management | `ResellersSection` | ✅ done |
| Admin Management | `AdminsStaffSection` | ✅ done |
| KYC Verification | `HostApplicationsSection` (Didit review queue) | ✅ done |
| Diamond & Coin Economy | `PackagesSection`, coin/diamond pricing RPCs | 🟡 partial |
| Withdraw Approval | `WithdrawalsSection` | ✅ done |
| Reports & Analytics | `AnalyticsSection` (owner-only `Analytics` tab, Figma Option B: Revenue/Users/Content/Hosts tabs, reads `admin_revenue_report()`) | ✅ done |
| Security & Audit Logs | `SecurityTwoStepSection` + `AuditLogSection` | ✅ done |
| *(Operations group, from admin console)* Moderation | `ReportsSection`, word filters | ✅ done |
| *(Operations)* Gifts | `GiftsSection` | ✅ done |
| *(Operations)* Events | `EventsSection` | ✅ done |
| *(Operations)* Support | `SupportSection` | ✅ done |

Admin console sidebar (per the doc's Admin box): Manage Users, Manage Hosts, Verify Zynalive ID,
Ban/Suspend/Unban, Review Reports, Moderate Live Streams, Approve Host Applications, Manage Gifts,
Manage Events, Customer Support, View Transactions, Agency Monitoring, Reseller Monitoring — all map to
existing `AdminConsole.tsx` sections already (`UsersSection`, `HostsSection`, `HostApplicationsSection`,
`ReportsSection`, `LiveRoomsSection`, `GiftsSection`, `EventsSection`, `SupportSection`,
`PaymentsSection`, `AgenciesSection`, `ResellersSection`) — no gap on the admin side either.

**Correction (18 Dec 2026):** an earlier version of this table and the 0.54.36 changelog entry said
"Reseller Management — no admin-side screen". That was wrong: `ResellersSection` already exists and
renders at `AdminConsole.tsx`'s `Resellers` tab (add/update a reseller by user ID, WhatsApp, discount%,
top up or remove diamond stock via `add_reseller_stock`, hide/show/remove) — it's the same screen behind
both the owner and admin "Reseller Management" rows. The only real gap below is Reports & Analytics/BI.

Agency and reseller consoles are **not** built on `AdminConsole.tsx` today — they're separate, simpler
mobile-first screens (`src/app/agency.tsx`, `src/app/reseller-center.tsx`) reached at `agency.zynalive.com`
and `reseller.zynalive.com` (`src/lib/subdomain.ts`). Every item in the doc's Agency Owner and Reseller
boxes already has a working RPC and screen section behind it (recruiting via the agency code, host list,
earnings, agency wallet/balance via `agency_balance`, withdrawal via `/earnings`, diamond stock via
`my_reseller_stock`, sends via `reseller_send_diamonds`) — this round gives them the same top-nav +
sidebar + widget-grid shell as owner/admin, not new functionality.

### Four-console mockup

Built in the same Figma file, new page "Four consoles: owner · admin · agency · reseller"
(`https://www.figma.com/design/gUWlwa3yNKt4yH2JiY56hI`), reusing the wireframe's top-nav/sidebar/widget
tokens. Each frame keeps the same dot convention as the gap table above (🟢 done · 🟡 partial · ⬜ not
started):

![Four consoles: owner, admin, agency, reseller](design/owner/four-consoles-composite.png)

- **Owner** — the wireframe shell with the architecture doc's 14-item sidebar plus the "Operations"
  group; dashboard adds a platform wallet tile and an admin/agency/reseller rollup.
- **Admin** — the doc's 13-item Admin sidebar; dashboard surfaces open reports, pending ID checks, live
  rooms and open support tickets.
- **Agency** — the doc's 10-item Agency Owner sidebar; dashboard surfaces hosts, host earnings, agency
  wallet, withdrawal requests and the invite link — all data that already exists in `agency_portal`,
  `agency_stats`, `agency_balance`.
- **Reseller** — the doc's 8-item Reseller sidebar; dashboard surfaces diamond stock, wallet balance,
  sales/profit and customer orders — all data that already exists in `my_reseller_stock` and the
  reseller transfer RPCs.

Diamond/bean unit names used throughout match the app's real brand units (`U.spend` = diamonds, `U.earn`
= beans; `src/lib/brand.ts`), not the generic "coins"/"diamonds" wording in the pasted doc.

### Architecture diagram (Canva)

The org chart, money-flow and access-level diagram itself — the document the owner pasted — was also
rebuilt as a standalone Canva infographic, for sharing outside the codebase (a slide, a printed sheet, a
page for new staff): https://canva.link/w34b390n50zdysf

### Still open — not decided by this round

- ~~**Owner sidebar's "Operations" group**~~ — owner confirmed (18 Dec 2026): it stays. The owner
  sidebar is the architecture doc's 14 items plus "Operations" (Moderation, Gifts, Events, Support)
  underneath, final.
- **Money flow** ("Users → Reseller Payment → Owner Wallet", with Owner Wallet branching to Agency
  Commissions / Host Withdrawals / Platform Revenue / Operational Expenses) and the **permission
  hierarchy** in the pasted doc describe a different payment and role flow than what's live today: users
  pay by Stripe or Google Play billing directly, and coins are credited only by `internal_credit_payment()`
  from a verified webhook or `payments-reconcile`, not via a reseller-mediated flow for everyone. The
  mockups above show the new navigation and screens only — **no RPC, RLS policy, or role/payment change
  has been made**. Any change to how money or roles actually flow needs the owner's explicit go-ahead
  first, per `AGENTS.md`'s "never trust the client" / "AI proposes, owners approve" rules.
- ~~**Reseller Management (admin-side)**~~ — correction (18 Dec 2026): `ResellersSection` already
  exists and is wired up; this was never actually a gap.
- ~~**Reports & Analytics (BI/analytics)**~~ — built (owner, 24 Dec 2026): three Figma options shown
  side by side (page "Owner: Reports & Analytics — 3 options", same file as above); the owner picked
  **Option B** (tabbed Revenue/Users/Content/Hosts). Shipped as `AnalyticsSection` in `AdminConsole.tsx`,
  owner-only (`Analytics` section, nav item "Reports & Analytics"). Revenue/Content/Hosts tabs read a new
  read-only RPC, `public.admin_revenue_report(p_days)` (`…20261224020000_admin_revenue_report.sql`,
  `security definer`, gated by `is_platform_admin()`, no new tables): revenue KPIs and a 30-day chart
  scoped to PKR (the dominant market — see the migration's own note on why other currencies aren't
  summed into one total), revenue by source/provider, top gifts by coins. The Users tab reuses the
  Briefing's own `ai_reports`/`ceo_briefing` KPIs rather than a second copy of the same numbers.

## Dashboard home page — 3 design options (18 Dec 2026, not yet built)

What shipped earlier this round (`src/app/agency.tsx`, `src/app/reseller-center.tsx`,
`src/components/admin/AdminConsole.tsx`) is only the **nav shell** — `ConsoleTopNav` + `AdminSidebar`
wrapped around each console's existing screens. The actual dashboard **home page** per role (KPI tiles,
charts, a decision queue) was mocked up earlier in Figma but never built into the real app; the live
`/owner`, `/admin`, `agency.tsx` "Make Money" tab and `reseller-center.tsx` still show their original
content, not a dashboard-style landing view.

Three structurally different options for that home page, same data, same nav shell, 4 roles each (12
frames), built in Figma (`gUWlwa3yNKt4yH2JiY56hI`, page "Dashboard home: 3 design options (A/B/C)"):

![Three dashboard-home design options — A, B, C, each with owner/admin/agency/reseller](design/owner/dashboard-home-three-options.png)

- **Option A — Metrics-first grid.** KPI tiles across the top (big numbers), then a two-column row:
  trend chart (left) + "Needs your decision" list (right), then a secondary rollup list.
- **Option B — Action/queue-first.** KPIs shrink to a slim inline strip; the dominant element is a
  single urgency-ranked action queue (severity-colored bar per row: high/medium/low/ok), with the
  rollup and chart demoted below it.
- **Option C — Trend/chart-first.** One large chart dominates the top; KPIs become small inline chips
  below it; secondary data is a real table (header row + striped rows) instead of a bulleted list.

None is recommended — per `AGENTS.md`'s redesign rule, this is the owner's call. The three options can
be picked once for all four consoles, or a different option per console (e.g. Option B for owner/admin
where approvals are time-sensitive, Option C for agency/reseller where the trend matters more).

**Every widget is tied to a real data source already in the app** — Briefing KPIs / `useQueueCounts` /
`health_runs` (owner, admin), `agency_portal` / `agency_stats` / `agency_balance` / `agency_commission`
(agency), `my_reseller_stock` + transfer history (reseller). Nothing shown is invented: each frame also
has a "Real gaps" banner listing the architecture-doc items with no screen behind them yet (Reports &
Analytics/BI, Wallet Management, Training, and the reseller items — Buy Diamonds from Owner, Deposit
Funds, Sell to Agencies, Customer Orders, Profit Reports). Building the admin frames' shorter 13-item
list (vs. today's 20-section list) would also narrow admin's reach (dropping Withdrawals, Refunds,
Settings, Packages, Audit log, AI proposals) — that is a staff-access decision for the owner, not made
here. **No app code changed this round** — Figma + docs only, per the redesign rule (three options,
no recommendation, no build until the owner picks).

## Option B built for all four consoles (18 Dec 2026)

Owner picked **Option B** for owner, admin, agency and reseller. Two corrections to the write-up above
once the real code was read:

- **Owner/admin already had the dashboard home page** — `AdminConsole.tsx`'s `BriefingSection` already
  rendered real KPIs (`BriefingHero`), a `DecisionList` over the same 6 queues (`useQueueCounts`), and
  `HealthCard` (`health_runs`). "Never built into the real app" was wrong for owner/admin specifically;
  Option B there is a **re-layout** of existing components, not new plumbing. `BriefingHero` and
  `HealthCard` were kept, placed below the queue — nothing was deleted.
- The "Real gaps" banner shown on the Figma frames was a note for that review only and was **not**
  shipped in the app UI; disabled sidebar items already say what isn't built.

What changed, by console:

- **Owner/admin** (`src/components/admin/Dashboard.tsx`, `AdminConsole.tsx`) — **this reaches phones
  too**, since `BriefingSection` renders the same on narrow and wide (only the surrounding nav chrome
  differs): `KpiRow` (big tiles) → `KpiStrip` (slim inline row). `DecisionList` now ranks its 6 queues by
  a fixed severity rule instead of a fixed order:

  | Queue | Severity when waiting |
  |---|---|
  | Withdrawals | high |
  | Reports | high |
  | Refunds | medium |
  | Host applications | medium |
  | Support | medium |
  | AI proposals | low |

  (`ok` when the queue is empty.) Severity-colored bar per row (`c.danger`/`c.warning`/`c.accent`/`c.success`).
  This table is a default the owner can change, not their own ranking — it wasn't reviewed with them.
- **Agency** (`src/app/agency.tsx`): a new "Dashboard" tab (wide only — phones keep the existing
  Make Money/Manage/Data chips, unaffected) showing a `KpiStrip` (Hosts, Live now, Verified, Commission
  when visible), an `ActionQueue` built from real counts (`stats.in_review` for applications,
  unverified-active-hosts for the verify queue — no "pending withdrawal requests" row, since no real
  count field exists for that), and a "Top hosts by earnings" list — `agency_portal`'s RPC already
  returns `earnings_lifetime: null` per host for the `agent` role (only `admin`/`manager` get real
  figures), so the list naturally stays empty for agents; no extra client-side gate was added or needed.
  Data-shaping logic and types moved
  to `src/lib/agencyDashboard.ts` (Clerk-free, unit-tested) so route files stay out of pure-logic tests,
  the same pattern used for `ConsoleTopNav`. Also fixed the "Dashboard" nav item sharing `sections:
  ['Make Money']` with three other items (would have highlighted all four together) — it now has its own
  `['Dashboard']` section.
- **Reseller** (`src/app/reseller-center.tsx`): a wide-only `KpiStrip` (Stock, Sent today, Sent this
  week) above the existing stock/send/history screen. "Sent" figures come from the same stock's transfer
  history already shown below (`kind === 'sent'` entries), not a new query. There's no separate approval
  queue here — the transfer history itself plays that role, so no `ActionQueue` was added. Pure logic in
  `src/lib/resellerDashboard.ts` (Clerk-free, unit-tested).

Not verified this round: the logged-in UI was not visually checked in a browser.

## Mobile dashboards — 3 design options (18 Dec 2026, not yet built)

Option B's dashboard content reaches phones already on owner/admin (shared `BriefingSection`), but it
is the unmodified web layout, not a mobile-specific design — and agency/reseller's new dashboard content
is wide/web-only, so phones there show none of it. Three structurally different **phone-width (390px)**
options, same data, built in Figma (`gUWlwa3yNKt4yH2JiY56hI`, page "Mobile dashboards: 3 design options
(A/B/C)"), 12 frames (3 options × 4 roles):

![Three mobile dashboard design options — A, B, C, each with owner/admin/agency/reseller](design/owner/dashboard-mobile-three-options.png)

- **Option A — Stacked cards, 2×2 KPI grid.** A 2-column KPI grid (not a 1-row strip, which wraps badly
  at 390px) over big 72px-tall queue rows with a full-width severity bar along the top of each card —
  easier to scan and tap one-handed than the web's thin left bar.
- **Option B — Segmented tabs (Overview / Queue / Health) + horizontal-scroll KPI chips.** Splits what
  the web page shows all at once into three swipeable tabs, defaulting to Queue (the actionable one),
  so a phone screen isn't asked to show hero + KPIs + queue + health all in one scroll. KPIs become a
  horizontally scrollable chip row instead of a grid or strip.
- **Option C — Priority feed.** One huge hero number ("12 things need your decision") replaces the KPI
  tiles/strip entirely; secondary KPIs shrink to small inline pill badges; the queue becomes a single
  dense 48px-row feed (dot + label + severity, no bars) so more of it fits above the fold.

None is recommended — per `AGENTS.md`'s redesign rule, this is the owner's call, and it can be the same
option as the already-built web Option B's content pattern or a different one. **Every widget mirrors
the same real data already used for the web build** (`BriefingSection`'s KPIs/`DecisionList`, agency's
`stats.in_review`/unverified-hosts/top-earners, reseller's stock + `kind === 'sent'` history) — nothing
invented. Reseller has no decision queue on mobile either, same as web — its options use the stock
number itself as the hero/primary content. **No app code changed this round** — Figma + docs only.

## Glassy kit — reusable Figma component library (18 Dec 2026)

Before any of the three mobile options is finalized, the owner asked for a reusable Figma component
first, matching the glass/frosted look already used across the app (`GlassPanel`/`GlowBackdrop`,
`src/components/ui.tsx`) instead of the one-off rectangles the mockup frames above use. Built in the
same Figma file (`gUWlwa3yNKt4yH2JiY56hI`), new page **"Glassy kit — components"**:

- **Color variables** (`Glass Kit Color` collection, modes Dark/Light, matching `neon`/`sunset` from
  `src/lib/theme.ts` exactly): `color/bg/surface`, `color/border/glass`, `color/text/primary`,
  `color/text/muted`, `color/bg/page`, and the four severity colors
  `color/severity/{high,medium,low,ok}` (danger/warning/accent/success).
- **Glass Panel** — component set, variant `Theme=Dark/Light`. The base frosted container: translucent
  surface, 1px hairline border, background blur (radius 46, matching `GlassBlur`'s intensity 46), subtle
  top sheen. Background for any card, chip, or row.
- **KPI Chip** — component set, variant `Theme=Dark/Light`. Value + label, hug-sized, blur 24.
- **Queue Row** — component set, variants `Theme=Dark/Light` × `Severity=High/Medium/Low/OK` (8 variants).
  Severity color bar + title/detail text + severity tag, all bound to the severity color variables —
  matches `ActionQueue`'s real severity mapping (high=danger, medium=warning, low=accent, ok=success).

All fills/borders/text are bound to the variables above (not hardcoded), so switching a component
instance's `Theme` variant switches every color at once. This is the piece the three mobile options
(above) should be rebuilt from once the owner picks one, instead of each option's hand-drawn rectangles.

A raw Figma component-set node always renders on a flat neutral grey "shelf" in the editor/exports —
that's Figma's own convention, not a design choice, and it hid the real translucency. Added a
**Showcase — Glassy kit** frame (same page) with real *instances* of all three components placed on
the app's actual dark (`neon`) and light (`sunset`) page backgrounds, so the frosted/blur effect reads
correctly. The glass surface itself now carries the app's real brand gradient — `neon`'s
`#9333EA → #7C3AED → #6D28D9` for Dark, `sunset`'s `#FF4E7A → #FF7A66 → #FFA14F` for Light — at the
same translucency the flat `color/bg/surface` used before (0.55 dark / 0.62 light), instead of a flat
tint. The gradient made Queue Row's severity tag (HIGH/MEDIUM/LOW/OK) hard to read wherever its color
was close to the gradient behind it — fixed by giving the tag a solid scrim pill (dark 40%-black /
light 80%-white) so it reads on any part of the gradient:

![Glassy kit showcase — Dark (neon) and Light (sunset) columns, gradient glass surface](design/owner/glassy-kit-showcase.png)

**No app code changed** — Figma + docs only.

## User detail — 3 page-split options (19 Dec 2026, not yet built)

Owner asked to split the Users → user-detail card (`UserDetailCard`, `ConsoleSections.tsx:186`,
currently an in-place panel opened from the Users table — header/status, `StatTiles`, the
moderation action buttons, `OwnerControls`, and the moderation history list) into separate pages.
Scope is this card only, not the console's other 21 sections or their own tab/sidebar navigation.

Three structurally different navigation splits, same data, same dark glassy skin as the live
console, built in Figma (`gUWlwa3yNKt4yH2JiY56hI`, page "User detail: 3 page-split options (owner
picks)"):

![Three page-split options for the user-detail card](design/owner/user-detail-page-split-options.png)

- **Option 1 — One page per area.** 4 separate pages: an Overview hub (header, stats, three nav
  rows) plus Moderation actions, Owner controls and History each on their own page with their own
  back button.
- **Option 2 — One page, segmented tabs.** Stays a single page/URL. Overview / Actions / History as
  swipeable tabs, the same pattern already built for the mobile dashboard's Overview/Queue/Health
  tabs (`MobileBriefing`). Owner controls folds into the Actions tab.
- **Option 3 — Overview + 2 secondary pages.** Overview is one full page with the moderation
  buttons inline (the most frequent task), plus two rows that open their own dedicated pages: Owner
  controls and History.

None is recommended — per `AGENTS.md`'s redesign rule, this is the owner's call. Whichever is
picked, the build still has to: keep the owner-only gate on `OwnerControls` and the existing
`StaffTwoStepGate`/role check (new routes must not skip 2FA), make sure h1.zynalive.com/
admin.zynalive.com's `/` rewrite still resolves any new nested route, and not regress the console's
existing back-to-Briefing behavior. **No app code changed this round** — Figma + docs only.

### Option 1 built (19 Dec 2026)

The owner picked **Option 1 — one page per area**. The old in-place `UserDetailCard` panel
(`ConsoleSections.tsx`) is gone; `UsersSection`'s "Open" button now navigates to a route instead of
setting local state:

- `src/components/admin/UserDetailPages.tsx` — the shared detail logic and all 4 pages
  (`UserOverviewPage`, `UserModerationPage`, `UserOwnerControlsPage`, `UserHistoryPage`), each with
  its own `useUserDetail(userId)` fetch of `admin_user_detail` and its own `DetailTopBar` back
  button. `ConsoleSections.tsx` now exports the small pieces these pages reuse (`Person`,
  `StatusPill`/`statusTone`, `fmt`/`date`/`idText`, `ReasonSheet`, the `UserDetail` type) instead of
  duplicating them.
- Routes: `src/app/owner/users/[id]/{index,moderation,owner-controls,history}.tsx` and the same 4
  files under `src/app/admin/users/[id]/` — thin wrappers that apply the same `StaffTwoStepGate`
  (and, for owner, `ForceOwnerTheme`) the existing `src/app/owner/index.tsx` / `admin/index.tsx` use,
  so the new routes get the same 2FA/role gate as the console itself, never skip it.
- `src/app/_layout.tsx` — `headerShown: false` added for all 8 new routes (they draw their own
  `DetailTopBar`, matching how `AdminConsole` already draws its own `ConsoleTopNav`).
- Owner controls and moderation gating are unchanged from before the split (same RPCs, same
  server-side role checks) — this was a navigation restructure, not a permissions change.
- `npx tsc --noEmit`, `npx expo lint`, `npm test` (148 passed), `npm run build:web` and
  `npm run check:duplicates` all pass; the new routes were spot-checked in a static web build
  (no console/page errors; shows the same "Configuration needed" fallback as every other console
  route in a container with no Clerk/Supabase credentials).

## Mobile dashboards — Option B built (18 Dec 2026)

The owner picked **Option B, uniform across all four consoles**. Built in
`src/components/admin/Dashboard.tsx` (`KpiChipRow`, `MobileBriefing`) and wired into each console's
dashboard home page, branching on the existing `width >= 900` wide/phone check already used throughout
these screens:

- **Owner/admin** (`AdminConsole.tsx`'s `BriefingSection`) — wide keeps the existing stacked layout
  (KPI strip, queue, health, full AI CEO briefing cards). Phones get `MobileBriefing`: segmented
  **Overview / Queue / Health** tabs (defaulting to Queue, the actionable one) over a horizontal-scroll
  KPI chip row. Overview holds the "Run briefing" button and the AI CEO briefing cards; Queue is the
  same `rankedQueue`-ranked list; Health is the existing `HealthCard`.
- **Agency** (`agency.tsx`) — the "Dashboard" tab was wide-sidebar only; it's now in the phone tab row
  too (`TABS`) and the default tab everywhere. Phones get `MobileBriefing` with **Overview / Queue**
  only (no Health tab — agency has no health check); Overview holds the top-hosts-by-earnings rollup.
- **Reseller** (`reseller-center.tsx`) — no tabs needed (the single page already is reseller's "queue":
  stock + send + history). The KPI strip was wide-only; phones now get `KpiChipRow`, the same
  horizontal-scroll chip row, always visible above the existing screen.

Same real data as before on every console — no new fields, no new queries. Not yet visually checked in
a browser (no Clerk/Supabase credentials in this container); `npx tsc --noEmit`, `npx expo lint`, and
`npm run check:duplicates` all pass.
