// Tests the Clerk-OAuth wiring around the MCP server with a fake `ClerkOAuthClient` standing in for the
// real Backend API call, so these run with no network access and no real Clerk instance: which resource
// URL gets asked for, what happens when authenticateRequest() refuses a token, and whether a real MCP
// client (the actual SDK, not hand-rolled JSON-RPC) can discover metadata and call a tool end to end.
// This does NOT exercise Clerk's own token verification or a real sign-in — that's verified by reading
// @clerk/backend's installed source directly (see docs/MCP_SERVER.md): `authenticateRequest(req,
// { acceptsToken: 'oauth_token', audience })` calls the Backend API's `idPOAuthAccessToken.verify()` (a
// real network-verified opaque-token check, never a local JWT decode) and, whenever `audience` is a
// non-empty string — which createWorker() always passes — rejects a token with no `aud` claim at all,
// not just a mismatched one (@clerk/backend/dist/internal.js, `assertOAuthAudienceClaim`). Issuer is
// enforced implicitly: the Backend API call is authenticated as this Clerk instance via
// `CLERK_SECRET_KEY`, so it can only verify tokens belonging to that instance.
import type { ClerkOAuthClient } from '@clerk/mcp-tools/fetch';
import { Client, StreamableHTTPClientTransport } from '@modelcontextprotocol/client';
import { beforeEach, describe, expect, it } from 'vitest';

import { createWorker, RESOURCE_URL } from '../src/index';
import type { Env } from '../src/env';

const CLERK_PUBLISHABLE_KEY = 'pk_live_Y2xlcmsuenluYWxpdmUuY29tJA'; // clerk.zynalive.com, same as wrangler.toml
const AUTH_SERVER_ORIGIN = 'https://clerk.zynalive.com';

const ctx: ExecutionContext = { waitUntil: () => {}, passThroughOnException: () => {} };

type TokenKind = 'valid' | 'expired' | 'wrong_audience' | 'session';

/** Encodes everything a test needs into a fake bearer token: kind:userId. */
function token(kind: TokenKind, userId = 'user_1') {
  return `${kind}:${userId}`;
}

/** Stands in for a real Clerk client. Mirrors what Clerk's own authenticateRequest promises: it only
 * ever accepts 'oauth_token', and checks the token's audience against the one createWorker() passes —
 * this is where a token for a different resource, or a Clerk *session* token, gets refused. */
function fakeClerkClient(): ClerkOAuthClient {
  return {
    async authenticateRequest(request, options) {
      expect(options.acceptsToken).toBe('oauth_token'); // never accepts a session token's type
      expect(options.audience).toBe(RESOURCE_URL); // always checked against this server's own resource
      const header = request.headers.get('authorization') ?? '';
      const match = /^Bearer (.+)$/.exec(header);
      if (!match) return { isAuthenticated: false, reason: 'missing_token', message: 'no bearer token' };
      const [kind, userId] = match[1].split(':');
      if (kind === 'session') return { isAuthenticated: false, reason: 'token_type_mismatch', message: 'a Clerk session token is not an OAuth access token' };
      if (kind === 'expired') return { isAuthenticated: false, reason: 'token_expired', message: 'token has expired' };
      if (kind === 'wrong_audience') return { isAuthenticated: false, reason: 'token_invalid_audience', message: `token audience does not match ${options.audience}` };
      if (kind !== 'valid') return { isAuthenticated: false, reason: 'token_invalid', message: 'unrecognized token' };
      return {
        isAuthenticated: true,
        toAuth: () => ({
          isAuthenticated: true,
          tokenType: 'oauth_token',
          id: 'tok_1',
          subject: userId,
          userId,
          clientId: 'client_1',
          scopes: ['profile'],
          getToken: async () => match[1],
        }),
      };
    },
  };
}

function fakeDb(profiles: Record<string, Record<string, unknown>>): Env['DB'] {
  return {
    prepare(sql: string) {
      return {
        bind(...args: unknown[]) {
          return {
            async first() {
              if (sql.includes('FROM profiles WHERE id = ?')) return profiles[String(args[0])] ?? null;
              return null;
            },
            async all() {
              return { results: [] };
            },
          };
        },
      };
    },
  } as unknown as Env['DB'];
}

function testEnv(): Env {
  return {
    DB: fakeDb({
      user_1: { id: 'user_1', username: 'zyna_user', display_name: 'Zyna User' },
      user_2: { id: 'user_2', username: 'other_user', display_name: 'Other User' },
    }),
    CLERK_PUBLISHABLE_KEY,
    CLERK_SECRET_KEY: 'sk_test_unused', // createWorker() is given a clerkClient override in every test, so this is never read
  };
}

/** A client wired to call the worker's own fetch() directly — no real HTTP, no real network. */
async function connectedClient(worker: ReturnType<typeof createWorker>, env: Env, bearer?: string) {
  const transport = new StreamableHTTPClientTransport(new URL(RESOURCE_URL), {
    fetch: (url, init) => worker.fetch(new Request(url, init), env, ctx),
    requestInit: bearer ? { headers: { Authorization: `Bearer ${bearer}` } } : undefined,
  });
  const client = new Client({ name: 'test-client', version: '1.0.0' });
  await client.connect(transport);
  return client;
}

describe('protected resource metadata', () => {
  it('serves RFC 9728 metadata for this exact resource, pointing at the Clerk authorization server', async () => {
    const worker = createWorker({ clerkClient: fakeClerkClient() });
    const res = await worker.fetch(
      new Request(`${new URL(RESOURCE_URL).origin}/.well-known/oauth-protected-resource/mcp`),
      testEnv(),
      ctx,
    );
    expect(res.status).toBe(200);
    const body = (await res.json()) as { resource: string; authorization_servers: string[] };
    expect(body.resource).toBe(RESOURCE_URL);
    expect(body.authorization_servers).toEqual([AUTH_SERVER_ORIGIN]);
  });

  it('does not serve protected-resource metadata for a path this server was never registered under', async () => {
    // RESOURCE_URL is a single string, not a list of alternatives, so there is no second resource whose
    // origin a request could mismatch against (that's what the library's 421 guards). What a single-resource
    // server can get wrong is serving metadata for an unregistered resource path — confirm it doesn't.
    const worker = createWorker({ clerkClient: fakeClerkClient() });
    const res = await worker.fetch(
      new Request(`${new URL(RESOURCE_URL).origin}/.well-known/oauth-protected-resource/not-a-real-resource`),
      testEnv(),
      ctx,
    );
    expect(res.status).not.toBe(200);
  });
});

describe('authorization server metadata', () => {
  it('derives discovery from the Clerk issuer and proxies its RFC 8414 document', async () => {
    const realFetch = globalThis.fetch;
    const stubDoc = { issuer: AUTH_SERVER_ORIGIN, authorization_endpoint: `${AUTH_SERVER_ORIGIN}/oauth/authorize`, token_endpoint: `${AUTH_SERVER_ORIGIN}/oauth/token` };
    globalThis.fetch = (async (input: RequestInfo | URL) => {
      const url = String(input instanceof Request ? input.url : input);
      if (url === `${AUTH_SERVER_ORIGIN}/.well-known/oauth-authorization-server`) {
        return new Response(JSON.stringify(stubDoc), { status: 200, headers: { 'content-type': 'application/json' } });
      }
      throw new Error(`unexpected fetch in test: ${url}`);
    }) as typeof fetch;
    try {
      const worker = createWorker({ clerkClient: fakeClerkClient() });
      const res = await worker.fetch(new Request(`${new URL(RESOURCE_URL).origin}/.well-known/oauth-authorization-server`), testEnv(), ctx);
      expect(res.status).toBe(200);
      expect(await res.json()).toEqual(stubDoc);
    } finally {
      globalThis.fetch = realFetch;
    }
  });
});

describe('authenticated tool calls', () => {
  it('lets a request with a valid Clerk OAuth access token call a protected tool', async () => {
    const worker = createWorker({ clerkClient: fakeClerkClient() });
    const client = await connectedClient(worker, testEnv(), token('valid'));
    const result = await client.callTool({ name: 'whoami', arguments: {} });
    expect(result.isError).toBeFalsy();
    expect(result.structuredContent).toMatchObject({ id: 'user_1', username: 'zyna_user' });
    await client.close();
  });

  it('serves repeated calls on the same connection consistently', async () => {
    const worker = createWorker({ clerkClient: fakeClerkClient() });
    const client = await connectedClient(worker, testEnv(), token('valid'));
    for (let i = 0; i < 3; i++) {
      const result = await client.callTool({ name: 'whoami', arguments: {} });
      expect(result.structuredContent).toMatchObject({ id: 'user_1' });
    }
    await client.close();
  });

  it('serves concurrent calls, both on one connection and across independent connections', async () => {
    const worker = createWorker({ clerkClient: fakeClerkClient() });
    const env = testEnv();
    const client = await connectedClient(worker, env, token('valid'));
    const sameConnection = Promise.all([0, 1, 2].map(() => client.callTool({ name: 'whoami', arguments: {} })));
    const otherConnections = Promise.all(
      [0, 1, 2].map(async () => {
        const c = await connectedClient(worker, env, token('valid'));
        const r = await c.callTool({ name: 'whoami', arguments: {} });
        await c.close();
        return r;
      }),
    );
    const [same, other] = await Promise.all([sameConnection, otherConnections]);
    for (const r of [...same, ...other]) expect(r.structuredContent).toMatchObject({ id: 'user_1' });
    await client.close();
  });

  it('never leaks one user\'s identity into another concurrent caller\'s result', async () => {
    const worker = createWorker({ clerkClient: fakeClerkClient() });
    const env = testEnv();
    const results = await Promise.all(
      [0, 1, 2, 3].map(async (i) => {
        const userId = i % 2 === 0 ? 'user_1' : 'user_2';
        const c = await connectedClient(worker, env, token('valid', userId));
        const r = await c.callTool({ name: 'whoami', arguments: {} });
        await c.close();
        return { userId, result: r };
      }),
    );
    for (const { userId, result } of results) expect(result.structuredContent).toMatchObject({ id: userId });
  });
});

describe.each([
  ['missing token', undefined],
  ['expired token', token('expired')],
  ['wrong-audience token', token('wrong_audience')],
  ['a Clerk session token used as an access token', token('session')],
] as const)('rejects %s', (_label, bearer) => {
  let worker: ReturnType<typeof createWorker>;
  beforeEach(() => {
    worker = createWorker({ clerkClient: fakeClerkClient() });
  });

  it('never lets the tool call through', async () => {
    await expect(connectedClient(worker, testEnv(), bearer).then((c) => c.callTool({ name: 'whoami', arguments: {} }))).rejects.toThrow();
  });

  it('answers the underlying HTTP request with an MCP-compatible 401 challenge', async () => {
    const res = await worker.fetch(
      new Request(RESOURCE_URL, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          accept: 'application/json, text/event-stream',
          ...(bearer ? { authorization: `Bearer ${bearer}` } : {}),
        },
        body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'whoami', arguments: {} } }),
      }),
      testEnv(),
      ctx,
    );
    expect(res.status).toBe(401);
    const challenge = res.headers.get('www-authenticate') ?? '';
    expect(challenge).toContain('Bearer');
    expect(challenge).toContain('resource_metadata="https://mcp.zynalive.com/.well-known/oauth-protected-resource/mcp"');
  });
});
