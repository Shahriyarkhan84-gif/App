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
