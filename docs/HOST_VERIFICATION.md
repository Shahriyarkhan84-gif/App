# Host identity verification (Didit)

Approval marks the user verified (`profiles.verified_at`), which shows the Host badge.

Hosts verify their identity (ID document scan + liveness selfie + face match)
with [Didit](https://didit.me) before they can **become a host**, **go live** or **withdraw
earnings**. All three gates are settings (`platform_settings.host_verification`:
`required_to_become_host`, `required_to_go_live`, `required_to_withdraw`; all default `true`).

**Becoming a host (17 Dec 2026):** `become_host()` — the RPC every client calls on first cover
upload, go-live or mode-change — now refuses (`verification_required`) a brand-new user unless
they already have an approved `host_applications` row, or already have a `hosts` row (see
grandfathering below). This is the owner's "Zynalive Verified ID & Host Management" architecture's
core piece: verification gates HOST, not just earning. A direct RPC call is gated the same as the
UI — "never trust the client" — so this can't be bypassed by skipping the app's own checks.

**Grandfathered hosts:** every host that existed before 17 Dec 2026 has `hosts.grandfathered =
true`, exempting them from `go_live()`'s own verification check (and from `become_host()`'s, though
that never re-applies to an existing host anyway) — nobody already streaming was cut off by this
change. **`required_to_go_live` is still `false` live**, left that way on purpose: `create.tsx`
reads it directly, and flipping it would wall off every unverified existing host (grandfathered or
not) in front of an app version that doesn't know about `grandfathered` yet. A *new* host who
becomes one after 17 Dec 2026 is, by definition, already verified (that's what let them become a
host), so `required_to_go_live`'s current off state only matters for grandfathered hosts anyway.
`required_to_withdraw` stays `true` regardless: gifts to an unverified streamer still build
earnings, they just can't be withdrawn until approval.

Manual staff "Verify Zynalive ID" (one-click promotion, see below) shipped 18 Dec 2026.
Suspend/ban with a rolling 2-minute video evidence buffer, and the full ID Management dashboard
from that architecture spec are later phases of the same plan, not built yet.

## In-app application (primary)

```
Hosting → "Continue verification" → /verify-form
   full name, phone (+92), CNIC number, CNIC front + back photos, face photo holding the CNIC, agency code (required), consent
   → host-application (edge fn, multipart; photos resized to ≤1600px JPEG in the app)
      → checks: format, agency code exists, not already verified, 5/day per user
      → POST verification.didit.me/v3/id-verification/  (front_image, back_image)  → OCR + authenticity
      → POST verification.didit.me/v3/face-match/       (user_image = face-with-CNIC, ref_image = CNIC portrait)
      → compares typed CNIC with the card's number and typed name with the card's name
      → internal_submit_host_application()  → approved | in_review | declined (+ Host badge, agency link, notification)
Owner command center → Host applications → approve / decline the in_review ones (review_host_application)
```

Decision rules (since `…150000_auto_approve_hosts.sql`):
- Under 18, ID declined or face declined → **declined**.
- Didit ID **Approved** + face match **Approved** + age 18+ → **approved automatically**, instantly:
  Host badge, host role, agency link and notification, no person involved.
- Didit hasn't decided ("In Review" / no result) or the age couldn't be read → **in_review** for a person.
- A typed CNIC number or name that differs from the card never blocks approval (Didit has verified the
  card and matched the face to it); it is kept as a note in `reasons` for the owner. Photos go only to Didit (visible to staff in
Didit's console under Manual Checks); Zynalive stores the name, phone, agency code,
the last 4 CNIC digits and the result (`host_applications`). Needs `DIDIT_API_KEY`.

### Agency code requirements

- **Required.** Every host application must include an agency code; an empty code
  is refused in the app, in `host-application` (`agency_code_required`) and in
  `internal_submit_host_application()`.
- **Must belong to an active agency.** The code is trimmed and upper-cased, then
  matched against `agencies.code` with `status = 'active'`; anything else is
  `invalid_agency_code`. This is checked **before** the photos are sent to Didit,
  so a wrong code costs no Didit check.
- **Format:** exactly 4 digits, 1000–9999 (e.g. `4821`), random and unique per agency. Checked in the app,
  in `host-application` and by a table constraint. Agencies find and share their code in the **Agency portal**
  (Profile → Agency portal). The code is issued once when the agency is created and never changes.
- **On approval** the host is linked to that agency, unless already linked to one.
- Hosting → "What you need" tells users to get the code from their agency first.

## Manual staff verification — "Verify Zynalive ID" (18 Dec 2026)

Owner/Admin (`is_platform_admin()`: `OWNER_ADMIN`/`SUPER_ADMIN`) and an agency's own
owner/manager (`admin_agency_ids()`, scoped to their own agency's users only) can click
**Verify Zynalive ID** on any user — in the admin console (Users or Hosts) or the Agency portal
(Manage → Hosts/Applications) — to promote them straight to a verified HOST, bypassing Didit
entirely. This is for cases staff want to decide themselves: an agency owner who has met the
person, or an admin handling an edge case the ID-check pipeline can't.

`verify_zynalive_id(p_user, p_note)`:
- Resolves the target's agency from their existing `hosts.agency_id` first (the agency actually
  vouching for them today), falling back to their latest `host_applications` row only when they
  have no `hosts` row yet — an agency's manager/admin can only verify someone tied to their own
  agency; a platform admin can verify anyone.
- Works with **no application at all** (a brand-new user, same as the "select user → click
  Verify" flow in the spec) — it calls the same `private.ensure_host()` as self-serve
  `become_host()`, but skips `become_host()`'s own `verification_required` check, since a human
  deciding by hand is the point.
- Sets `hosts.verification_status = 'approved'`, `verification_method = 'manual'`, and closes
  out any still-`in_review` application for that user so it drops out of the review queue.
- Refuses with `already_verified` on an already-approved host, `forbidden` outside the permission
  matrix above, `agency_suspended` if an agency caller's own agency is suspended (a platform admin
  is unaffected), `under_age` for a profile with `age_check = 'minor'` (for every caller, including
  platform admins — the same rule the Didit path always enforces), and notifies the user the same
  way an admin-reviewed application does.

`hosts.verification_method` (`'ai' | 'manual'`) distinguishes this (and a staff member's
`review_host_application()` approval — also "manual", since a human decided) from Didit's own
automatic approval. Surfaced next to "ID check" in the admin console's user detail card
(`admin_user_detail()`).

## Hosted-page flow (fallback)

```
Create tab → "Verify identity" → didit-session (edge fn)
   → POST verification.didit.me/v3/session/ {workflow_id, vendor_data: clerk user id, callback}
   → internal_start_host_verification()  (hosts.verification_status = pending)
   → app opens Didit's hosted URL → user scans ID + selfie
   → Didit redirects to SITE_URL/verify-return?to=zynalive://… (closes the in-app browser)
Didit → didit-webhook (edge fn)
   → read the raw body, then verify (constant-time HMAC-SHA256, current or rotated -Previous secret):
       X-Signature-V2 = canonical JSON (sorted keys, compact, Unicode kept) → X-Signature = exact raw
       bytes → deprecated X-Signature-Simple = "{timestamp}:{session_id}:{status}:{webhook_type}"
   → freshness from the SIGNED body `timestamp` (≤ 5 min), never the unsigned X-Timestamp header
   → status.updated / data.updated for our sessions only; entity/transaction/activity events acknowledged
   → atomic claim on event_id (fallback session:status:type) in processed_webhook_events;
     released on failure and answered 500 so Didit retries (~1 min, then ~4 min)
   → GET /v3/session/{id}/decision/  ← authoritative status, never trust the body alone
   → internal_apply_host_verification() → hosts.verification_status + notification
```

Statuses: `unverified → pending → (in_review) → approved | declined`. Expired or
abandoned sessions return the host to `unverified`. Only the host's most recent
session changes their status, so a late webhook for an old session can't undo
a newer result. Declined hosts can retry.

## Privacy

Only a non-PII summary is stored (`host_verifications.summary`: per-check
statuses, document type, issuing country). Names, dates of birth, document
numbers and images stay in Didit. Users can read only their own verification
rows; owners can read all.

## Setup

1. Create a Didit account at [business.didit.me](https://business.didit.me).
2. Create a KYC workflow with features `OCR` → `LIVENESS` (passive) → `FACE_MATCH`
   (decline threshold 50). Copy its workflow ID.
3. API & Webhooks: copy the API key; add a webhook destination
   `https://<project>.supabase.co/functions/v1/didit-webhook`, version v3,
   events `status.updated` and `data.updated`; copy its signing secret (`secret_shared_key`).
   Test with API & Webhooks → Try Webhook. If the endpoint sits behind Cloudflare, allow 18.203.201.92.
4. Set Supabase secrets `DIDIT_API_KEY`, `DIDIT_WORKFLOW_ID`, `DIDIT_WEBHOOK_SECRET`
   (and `SITE_URL`, already used by Stripe returns).

## Tests

- `supabase/tests/20_host_verification.sql`: clients can't set their own status,
  gating, idempotent replays, stale-session protection, RLS, and `verify_zynalive_id()`'s
  permission matrix (non-staff forbidden, agency scoped to its own applicants, platform admin can
  verify anyone including a user with no application, already-verified refused).
- `supabase/tests/40_host_applications.sql`: `verification_method` is `ai` for Didit's own
  auto-approval and `manual` for a human `review_host_application()` approval.
- `supabase/functions/_shared/didit_test.ts`: V2, raw and Simple signatures against vectors from an
  independent Python implementation of Didit's documented algorithms (Unicode, escapes, whole-number
  floats); V2 survives re-encoding while raw does not; rotated secrets; tamper / wrong-secret /
  unsigned / malformed rejection; a replay with a refreshed X-Timestamp is still rejected by the signed
  body timestamp.
