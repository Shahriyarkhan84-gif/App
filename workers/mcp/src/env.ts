export type Env = {
  DB: D1Database;
  /** Clerk publishable key (pk_live_…) — public, same value the app uses. */
  CLERK_PUBLISHABLE_KEY: string;
  /** Clerk Backend API secret key (sk_…). Secret: wrangler secret put CLERK_SECRET_KEY. */
  CLERK_SECRET_KEY: string;
};
