import { isClerkAuthInfo, type ClerkAuthInfo } from '@clerk/mcp-tools/fetch';
import type { McpServer } from '@modelcontextprotocol/server';
import { z } from 'zod';

import { giftCatalog, liveRooms, myProfile, profileByNumber } from './db';
import type { Env } from './env';

function json(data: unknown) {
  return { content: [{ type: 'text' as const, text: JSON.stringify(data) }], structuredContent: data as Record<string, unknown> };
}

/** Registers every tool this read-only MCP server exposes. `authInfo` is the verified Clerk OAuth
 * identity for this request (see src/index.ts); every tool here needs one signed-in Zynalive user,
 * so callers must already be past the Clerk auth check by the time this runs. */
export function registerTools(server: McpServer, authInfo: ClerkAuthInfo | undefined, env: Env) {
  server.registerTool(
    'whoami',
    { title: 'My profile', description: "The signed-in Zynalive user's own profile." },
    async () => {
      if (!isClerkAuthInfo(authInfo)) throw new Error('not_authenticated');
      const profile = await myProfile(env.DB, authInfo.extra.userId);
      if (!profile) throw new Error('profile_not_found');
      return json(profile);
    },
  );

  server.registerTool(
    'get_profile',
    {
      title: 'Look up a public profile',
      description: 'The public profile for a Zynalive 8-digit user number (same data the public profile page shows).',
      inputSchema: z.object({ user_number: z.number().int().min(10000000).max(99999999) }),
    },
    async ({ user_number }) => {
      const profile = await profileByNumber(env.DB, user_number);
      if (!profile) throw new Error('user_not_found');
      return json(profile);
    },
  );

  server.registerTool(
    'list_live_rooms',
    {
      title: 'List live rooms',
      description: 'Currently live rooms, busiest first (the same public catalog the app Discover feed shows).',
      inputSchema: z.object({ limit: z.number().int().min(1).max(100).optional() }),
    },
    async ({ limit }) => json(await liveRooms(env.DB, limit ?? 20)),
  );

  server.registerTool(
    'list_gifts',
    { title: 'List the gift catalog', description: 'Every active virtual gift and its diamond price.' },
    async () => json(await giftCatalog(env.DB)),
  );
}
