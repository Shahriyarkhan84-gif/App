# MCP server (`workers/mcp/`)

A read-only Model Context Protocol server exposing a small slice of public/own-profile Zynalive
data to MCP clients (e.g. an AI assistant a user has connected to their account), protected by
Clerk OAuth. Runs as a Cloudflare Worker at `https://mcp.zynalive.com/mcp`.

## Architecture

Built on `@clerk/mcp-tools/fetch`'s `createClerkMcpWorker`, which wraps the MCP TypeScript SDK
(`@modelcontextprotocol/server`) with Clerk OAuth protection. It is not custom-built here — the
library does the OAuth-protocol work; this repo only supplies the resource URL, the tools, and the
D1-backed read queries.

- `src/index.ts` — `RESOURCE_URL` (the resource/audience, hardcoded to match `wrangler.toml`'s
  custom domain rather than read from an env var, so it can't drift from what's actually deployed)
  and `createWorker()`, which builds the Clerk-protected Worker.
- `src/tools.ts` — the 4 read-only tools: `whoami`, `get_profile`, `list_live_rooms`, `list_gifts`.
- `src/db.ts` — the only D1 queries the server issues, all `SELECT`. The D1 binding itself can't be
  scoped read-only; `test/db.test.ts` checks no query here is a write.
- `src/env.ts` — the Worker's `Env` type (`DB`, `CLERK_PUBLISHABLE_KEY`, `CLERK_SECRET_KEY`).

## What Clerk OAuth protection actually does here

Verified by reading the installed `@clerk/backend` and `@clerk/mcp-tools` source (not just their
type declarations or README), not merely assumed from the API shape:

- Every protected request is verified with Clerk's own `authenticateRequest(request, { acceptsToken:
  'oauth_token', audience: RESOURCE_URL })`. For an OAuth access token this calls the Backend API's
  `idPOAuthAccessToken.verify()` — a real network-verified opaque-token check, never a local JWT decode.
- `acceptsToken: 'oauth_token'` means a Clerk *session* token is refused outright, by Clerk itself,
  regardless of anything else (`@clerk/backend/dist/index.js`, `verifyToken` explicitly rejects
  OAuth-shaped tokens and tells the caller to use `authenticateRequest` instead; the reverse direction
  — a session token offered where an OAuth token is required — fails the opaque-token verify call).
- `audience: RESOURCE_URL` is enforced by `assertOAuthAudienceClaim` (`@clerk/backend/dist/internal.js`):
  given a non-empty expected audience (which `createWorker()` always passes), it throws both when the
  token's `aud` doesn't match *and* when the token has no `aud` claim at all — the audience check fails
  closed, it does not silently pass an unscoped token.
- Issuer is enforced implicitly, not via a separate claim check: the Backend API call itself is
  authenticated as the Zynalive Clerk instance via `CLERK_SECRET_KEY`, so it can only resolve and
  verify tokens that belong to that instance.
- `/.well-known/oauth-protected-resource/mcp` (RFC 9728) is served locally, no network call, derived
  from the Clerk publishable key.
- `/.well-known/oauth-authorization-server` (RFC 8414) is proxied live from Clerk's Frontend API
  (`https://clerk.zynalive.com`); a 502 means that fetch failed.
- Missing/invalid/expired/wrong-audience/session tokens all get an MCP-compatible `401` with a
  `WWW-Authenticate: Bearer resource_metadata="..."` challenge (insufficient scope gets `403`).

`test/mcp-server.test.ts` exercises the Worker's own wiring (which resource URL is asked for, what
happens when `authenticateRequest` refuses a token, concurrent/repeated calls, identity isolation
between concurrent callers) against a real `@modelcontextprotocol/client` connection, with a fake
`ClerkOAuthClient` standing in for the network call. **It does not exercise Clerk's own token
verification or a real sign-in** — that's covered by reading `@clerk/backend`'s source above, not by
an integration test against a live Clerk instance. This server has not been deployed, and no real
Clerk sign-in has been tested end-to-end against it.

## One-time manual setup (can't be scripted from this repo)

1. **Clerk Dashboard**: enable "Include Audience" for OAuth access tokens on the production
   instance — without it, tokens carry no `aud` claim, and (per the audience enforcement above)
   every request would be rejected, not silently accepted.
2. Confirm the `zynalive.com` zone is on this Cloudflare account (true per the ongoing Cloudflare
   migration) — `wrangler deploy` then provisions the `mcp.zynalive.com` custom domain itself.
3. `wrangler secret put CLERK_SECRET_KEY` (never committed; `CLERK_PUBLISHABLE_KEY` is public and
   lives in `wrangler.toml`).
4. `wrangler deploy` (not yet run — this server exists in the repo but is not deployed).

## Commands

```bash
cd workers/mcp
npm run typecheck   # tsc --noEmit
npm test            # vitest run
npm run dev          # wrangler dev
npm run deploy       # wrangler deploy
```
