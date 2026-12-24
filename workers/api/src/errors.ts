/** Same error shape as the Supabase Edge Functions: { error: { code, message } }. Never leaks internals. */
export class ApiError extends Error {
  constructor(public status: 400 | 401 | 403 | 404 | 409 | 413 | 415 | 429 | 500 | 502 | 503, public code: string, message?: string) {
    super(message ?? code);
  }
}
