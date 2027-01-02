export type Env = {
  DB: D1Database;
  MEDIA: R2Bucket;
  /** Clerk Frontend API URL, e.g. https://clerk.zynalive.com (tokens' iss). */
  CLERK_ISSUER: string;
  /** Optional comma-separated origins allowed as the token's azp. */
  CLERK_AUTHORIZED_PARTIES?: string;
  /** Svix secret (whsec_…) of the Clerk webhook endpoint. Secret: wrangler secret put. */
  CLERK_WEBHOOK_SECRET?: string;
  /** Public address of the R2 media bucket (custom domain). */
  MEDIA_PUBLIC_BASE: string;
  /** Clerk Backend API secret key (sk_…), for phone sign-in's find/create-user and sign-in-ticket
   * calls. Secret: wrangler secret put CLERK_SECRET_KEY. */
  CLERK_SECRET_KEY: string;
  /** Didit API key (Business Console → API Keys), for phone OTP send/check. Secret: wrangler
   * secret put DIDIT_API_KEY. */
  DIDIT_API_KEY: string;
  /** Phase 2: one Durable Object per live room, for its chat. */
  CHAT_ROOM: DurableObjectNamespace;
  /** Phase 2: one Durable Object per DM thread (unordered user-id pair). */
  DM_THREAD: DurableObjectNamespace;
};
export type Vars = { userId: string };
