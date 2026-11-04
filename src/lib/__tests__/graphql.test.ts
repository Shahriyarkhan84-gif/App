import { graphqlRequest, GraphQLRequestError } from '../graphql';

const reply = (status: number, body: unknown) =>
  jest.fn().mockResolvedValue({ ok: status < 400, status, json: async () => body }) as unknown as typeof fetch;

describe('graphqlRequest', () => {
  const opts = { url: 'https://db.example.co/', anonKey: 'anon', token: 'user-jwt' };

  it('posts the query with the user token to /graphql/v1', async () => {
    const fetchImpl = reply(200, { data: { ok: true } });
    await expect(graphqlRequest('{ ok }', { a: 1 }, { ...opts, fetchImpl })).resolves.toEqual({ ok: true });
    const [url, init] = (fetchImpl as jest.Mock).mock.calls[0];
    expect(url).toBe('https://db.example.co/graphql/v1');
    expect(init.headers.Authorization).toBe('Bearer user-jwt');
    expect(init.headers.apikey).toBe('anon');
    expect(JSON.parse(init.body)).toEqual({ query: '{ ok }', variables: { a: 1 } });
  });

  it('falls back to the public key when signed out', async () => {
    const fetchImpl = reply(200, { data: {} });
    await graphqlRequest('{ x }', undefined, { ...opts, token: null, fetchImpl });
    expect((fetchImpl as jest.Mock).mock.calls[0][1].headers.Authorization).toBe('Bearer anon');
  });

  it('throws GraphQL errors and HTTP errors', async () => {
    await expect(graphqlRequest('{ x }', undefined, { ...opts, fetchImpl: reply(200, { errors: [{ message: 'permission denied' }] }) }))
      .rejects.toThrow(new GraphQLRequestError('permission denied'));
    await expect(graphqlRequest('{ x }', undefined, { ...opts, fetchImpl: reply(500, {}) })).rejects.toThrow('GraphQL request failed (500)');
  });
});
