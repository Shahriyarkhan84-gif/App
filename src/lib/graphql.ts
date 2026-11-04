import { useAuth } from '@clerk/clerk-expo';
import { useCallback } from 'react';

import { env } from '@/lib/env';

/**
 * GraphQL client for Supabase's /graphql/v1 (pg_graphql; docs/GRAPHQL_N8N.md).
 * Same sign-in token, grants and row level security as the REST client in `@/lib/supabase`, so a
 * query can only return rows the user may already read. Money, roles and moderation still change
 * only through the database's checked functions (exposed as mutations, same rules as rpc()).
 */
export type GraphQLError = { message: string; path?: (string | number)[] };
export class GraphQLRequestError extends Error {
  constructor(message: string, readonly errors: GraphQLError[] = []) {
    super(message);
    this.name = 'GraphQLRequestError';
  }
}

export async function graphqlRequest<T>(
  query: string,
  variables: Record<string, unknown> | undefined,
  opts: { url: string; anonKey: string; token: string | null; fetchImpl?: typeof fetch },
): Promise<T> {
  const res = await (opts.fetchImpl ?? fetch)(`${opts.url.replace(/\/$/, '')}/graphql/v1`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      apikey: opts.anonKey,
      Authorization: `Bearer ${opts.token ?? opts.anonKey}`,
    },
    body: JSON.stringify({ query, variables: variables ?? {} }),
  });
  if (!res.ok) throw new GraphQLRequestError(`GraphQL request failed (${res.status})`);
  const json = (await res.json()) as { data?: T; errors?: GraphQLError[] };
  if (json.errors?.length) throw new GraphQLRequestError(json.errors[0].message, json.errors);
  if (json.data === undefined) throw new GraphQLRequestError('GraphQL returned no data');
  return json.data;
}

/** `const gql = useGraphQL(); const data = await gql<MyType>(QUERY, { id })` */
export function useGraphQL() {
  const { getToken } = useAuth();
  return useCallback(
    async <T,>(query: string, variables?: Record<string, unknown>) =>
      graphqlRequest<T>(query, variables, { url: env.supabaseUrl, anonKey: env.supabaseAnonKey, token: (await getToken()) ?? null }),
    [getToken],
  );
}
