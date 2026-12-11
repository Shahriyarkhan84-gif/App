# GraphQL + n8n architecture

Two additions to the existing stack (ARCHITECTURE.md), chosen 5 Nov 2026:

1. **GraphQL API for the app**: Supabase's built-in `pg_graphql` at `/graphql/v1`. No new server.
2. **n8n for back-office automations**: self-hosted on Render, reading only two summary views.

The money rules don't move: balances, prices, roles and moderation still change only inside the database's `security definer` functions, with row level security on every table.

```
 Phone app / website ──┬── REST (supabase-js, PostgREST)  ─┐
  (Clerk sign-in JWT)  ├── GraphQL /graphql/v1 (pg_graphql) ┼──▶ Postgres (RLS on every table,
                       └── Edge Functions (payments, live)  ─┘        money via security definer fns)
                                                                         │
                     new host application / agency request /             │ AFTER INSERT triggers
                     withdrawal / refund / report / ticket               ▼ (ids only, signed)
                                                            pg_net ── HTTPS POST ──▶ n8n webhook
                                                                                      │
 n8n (Render, Docker)  ◀── read-only login role `n8n_automation` ── automation.pending_queue
   ├─ Events → owner alert email                                     automation.daily_kpis
   ├─ Daily report 9:07 (Pakistan time)
   └─ Waiting-queue reminder every 3 h
```

## 1. GraphQL (`pg_graphql`)

- Enabled by `supabase/migrations/20261105010000_graphql_automation.sql`. Field names are camelCase (`inflect_names`).
- **Same security as REST:** the request carries the user's Clerk token (`src/lib/graphql.ts`), so `pg_graphql` runs as the `authenticated` role with the user's id. RLS decides which rows come back. Functions granted to `authenticated` show up as mutations, with the same checks as `rpc()`.
- **Client:** `useGraphQL()` from `@/lib/graphql`.

```ts
const gql = useGraphQL();
const data = await gql<{ roomsCollection: { edges: { node: { id: string; title: string; viewerCount: number } }[] } }>(`
  query LiveNow($first: Int!) {
    roomsCollection(filter: { status: { eq: "live" } }, orderBy: [{ viewerCount: DescNullsLast }], first: $first) {
      edges { node { id title viewerCount } }
    }
  }`, { first: 20 });
```

- **When to use which:** use GraphQL for read screens that join several tables in one round trip (profile pages, agency portal, admin lists). Keep `rpc()` for money and moderation actions, and Realtime for live updates. Screens move over one at a time; nothing is rewritten in bulk.
- **Explore the schema:** Supabase dashboard → API Docs → GraphQL (GraphiQL), signed in as a test user.

## 2. n8n automations

| Workflow (`automation/n8n/`) | Trigger | Does |
|---|---|---|
| `01-events-owner-alert.json` | Webhook from the database (new host application, agency request, withdrawal, refund, report, support ticket) | Checks the shared secret, reads the waiting queue, emails the owner |
| `02-daily-report.json` | Every day 9:07 Pakistan time | Emails yesterday's sign-ups, payers, revenue, diamonds gifted, lives started |
| `03-queue-reminder.json` | Every 3 hours | Emails a reminder if anything is still waiting in Admin |
| `10-diagram-backend-automation.json` | None (diagram) | Map of the backend automation: triggers → Edge Functions → database → workers and n8n → results. Picture: `docs/design/n8n/10-diagram-backend-automation.png` |
| `11-diagram-app-architecture.json` | None (diagram) | Map of the app: devices → screens → sign-in → backend (Supabase, Cloudflare) → outside services. Picture: `docs/design/n8n/11-diagram-app-architecture.png` |

The two diagram workflows use only "No operation" steps and sticky notes: importing or running them changes nothing, and they need no credentials. Edit the boxes in `scripts/make-n8n-diagrams.py` and run `python3 scripts/make-n8n-diagrams.py automation/n8n docs/design/n8n` to rebuild both files and pictures.

### Security
- n8n **never holds the Supabase service key**. It logs in with its own Postgres role, which can only `SELECT` from `automation.pending_queue` and `automation.daily_kpis`. Those views hold totals and counts only, with no names, emails, messages or payment rows (tested in `10_must_pass.sql`).
- Database → n8n events carry only the event name and a row id, signed with a 32+ character secret (`X-Zynalive-Secret`). The first workflow ignores anything without it.
- Events are off until the owner fills in `private.automation_config`. A failing or slow n8n can never block or fail the insert that triggered it.
- n8n can't change money, roles or moderation. Approvals stay in Admin, where people decide.
- Self-hosted, so no new processor beyond Render (docs/legal/09). Run history stays on the Render disk.

### Owner setup (once)
1. **Database:** apply `20261105010000_graphql_automation.sql`, then in the SQL Editor create n8n's login (choose a strong password):
   ```sql
   create role n8n_automation login password 'choose-a-long-password' in role automation_reader;
   insert into private.automation_config (webhook_url, secret, enabled)
     values ('https://zynalive-n8n.onrender.com/webhook/zynalive-events', 'paste-a-32+-character-random-secret', true)
     on conflict (id) do update set webhook_url = excluded.webhook_url, secret = excluded.secret, enabled = true;
   ```
2. **Render:** Blueprint → sync `render.yaml` (adds `zynalive-n8n`, Starter plan with a 1 GB disk). Set `WEBHOOK_URL`, `ZYNALIVE_WEBHOOK_SECRET` (same secret as above) and `OWNER_EMAIL`. `N8N_ENCRYPTION_KEY` is generated; never change it.
3. **n8n:** open the URL, create the owner account (turn on 2-step sign-in), then add two credentials:
   - **Postgres** "Zynalive automation (read-only)": Supabase → Connect → Session pooler host and port; user `n8n_automation.<project-ref>`; the password from step 1; SSL on.
   - **SMTP** "Zynalive email (SMTP)": Resend SMTP (`smtp.resend.com`, port 465, user `resend`, password = a Resend API key with send-only access).
4. Import the three automation files (and the two diagrams if you like), pick those credentials in each node, and switch them **Active**.

### Adding an automation
Add a view to the `automation` schema (totals only), grant `select` to `automation_reader`, add a test in `10_must_pass.sql`, and export the new workflow JSON into `automation/n8n/`. Never give n8n write access to `public` tables. An automation that needs to change something calls an existing Edge Function with its own auth, or proposes an `ai_actions` row for the owner to approve.
