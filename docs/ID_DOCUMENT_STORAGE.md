# Storing ID documents in Zynalive's own storage

Owner decision, 2 Jan 2027: start storing CNIC/passport images in Zynalive's own Cloudflare R2,
instead of only Didit holding them. **This is a design document, not an implementation.** No
bucket was created, no code was written, and no image — real or synthetic — was uploaded anywhere
in this pass.

## What this actually reverses

Today, host verification (`supabase/functions/didit-session/index.ts`) only ever redirects the
host to a Didit-hosted verification page and gets a webhook result back — Zynalive's backend
never receives or touches an image at all. And **`src/app/privacy.tsx` (line 18) currently tells
every user, in writing**:

> "Host verification: if you apply to host, your name, phone, CNIC number, agency code, photos of
> your CNIC and a selfie. The photos and full CNIC are sent to our partner Didit to check; we keep
> your name, phone, agency code, the last 4 CNIC digits, a one-way code of the CNIC (to stop
> duplicate accounts) and the result, **never the photos**."

Storing the photos in Zynalive's own R2 directly contradicts this specific, already-published
promise — not a gap to fill in, a stated commitment to reverse. The privacy page must be rewritten
(and arguably users who already verified under the old promise should be told, not just new ones
going forward) before — not after — any image is actually stored. This is the single most
important fact in this document.

## Is it even technically possible to get the images from Didit?

**Yes — confirmed via Didit's own docs, not assumed.** Didit's **Export Session Files API**
(`GET` via the sessions API, scoped key needs `media: read` + `decisions: read`) prepares a ZIP of
every file for a session — document sides, selfies, liveness videos — in original quality. It's
async (202 → poll until `READY` → download), the ZIP is deleted 24h after creation, and every
export is written to Didit's own audit log. A separate `generate-pdf` endpoint embeds document
images inline for compliance/audit use, if a ZIP of originals isn't what's wanted.

So building this is possible; it is not possible to say from this environment whether doing so is
consistent with Zynalive's existing contract/terms with Didit — that's worth confirming with Didit
directly given it changes who else holds copies of regulated identity documents.

## What a safe design requires

The existing media bucket (`zynalive-media`, `MEDIA_PUBLIC_BASE` in `workers/api/wrangler.toml`)
is **public** — profile photos, covers, gift images, all served straight to anyone. ID documents
must never use that pattern. Concretely:

- **A separate, private R2 bucket** (e.g. `zynalive-id-documents`) — no public domain, never bound
  to a public Worker route, never CDN-cached.
- **Short-lived signed URLs only**, generated server-side on demand, expiring in minutes — never a
  stored "public-ish" link, never embedded in any list response by default.
- **Access control**: a **new admin permission category** is needed — today's `ADMIN_PERMISSIONS`
  (`AdminConsole.tsx`: `users`, `hosts`, `agencies`, `moderation`, `support`, `withdrawals`) has
  nothing for identity-document review. Add one (e.g. `'verification'`) and gate every
  signed-URL-issuing endpoint on it, following the exact pattern `my_admin_permissions()` already
  enforces elsewhere in this app — don't invent a different authorization mechanism for this one
  feature.
- **Audit every access**, via the existing `private.audit(...)` pattern already used for other
  sensitive actions — who viewed which user's documents, when, not just who could.
- **Retention period — a policy decision, not a technical one. Not invented here.** Real-world KYC
  retention ranges from "delete immediately once verification completes" to "retain N years for
  AML/regulatory reasons" depending on jurisdiction and sector. Pakistan's PECA and any
  sector-specific KYC/AML obligation Zynalive is actually subject to would decide this number —
  this document has no authority or visibility to pick one. **The owner must specify an exact
  retention period before a single image is stored.**
- **Deletion must actually happen.** Whatever retention period is chosen needs a real expiring job
  that deletes the R2 objects, and `delete-account.tsx`/`account-deletion.tsx` must delete them
  immediately on account deletion rather than leaving them orphaned in R2 — today's account
  deletion flow has no storage-deletion step for this bucket because the bucket doesn't exist yet;
  this is new surface area to build, not an existing flow to extend.

## Open question the owner must answer before any of this is built

**Exact retention period** (e.g. "30 days after verification," "delete on approval," "7 years per
a named regulation") — and separately, confirmation that storing these images doesn't conflict
with Zynalive's existing agreement with Didit. Until both are answered, the recommended path is to
change nothing: today's "Didit-only, never the photos" design is already the safer default,
confirmed clean by this session's own privacy-officer audit.
