// Zynalive read-only MCP server (owner, 26 Dec 2026): read-only app data for MCP clients, protected by
// Clerk OAuth. A client must present a Clerk OAuth access token — never a Clerk session token, which
// Clerk's own verifier below always refuses since it only ever accepts `acceptsToken: 'oauth_token'`
// — whose audience is exactly this server's resource URL. See docs/MCP_SERVER.md.
import { createClerkMcpWorker, type ClerkEnv, type ClerkOAuthClient, isClerkAuthInfo } from '@clerk/mcp-tools/fetch';
import { McpServer } from '@modelcontextprotocol/server';

import type { Env } from './env';
import { registerTools } from './tools';

/** The exact resource URI this server is registered under — also its tokens' required audience. Must
 * match wrangler.toml's custom domain route and whatever a client's OAuth metadata discovery derives. */
export const RESOURCE_URL = 'https://mcp.zynalive.com/mcp';

/** Builds the Worker export. `clerkClient` is only ever overridden by tests — production always omits
 * it, so every request is verified for real against `CLERK_SECRET_KEY`/`CLERK_PUBLISHABLE_KEY` in the
 * Worker's own `env`, with this server's exact URL enforced as the token's audience. */
export function createWorker(overrides: { clerkClient?: ClerkOAuthClient | (() => ClerkOAuthClient | Promise<ClerkOAuthClient>) } = {}) {
  return createClerkMcpWorker<Env & ClerkEnv>({
    resourceUrl: RESOURCE_URL,
    clerkClient: overrides.clerkClient,
    server: ({ authInfo, env }) => {
      const server = new McpServer({ name: 'zynalive-mcp', version: '0.1.0' });
      registerTools(server, isClerkAuthInfo(authInfo) ? authInfo : undefined, env);
      return server;
    },
  });
}

export default createWorker();
