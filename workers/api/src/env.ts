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
  /** Twilio Verify auth — either an API Key (recommended) or the Account SID + Auth Token; set
   * whichever pair you have, never both. All secrets: wrangler secret put.
   * API Key: Console → Account → API keys & tokens. SID starts with SK…, paired with its Secret. */
  TWILIO_API_KEY_SID?: string;
  TWILIO_API_KEY_SECRET?: string;
  /** Account SID (AC…) + Auth Token, from the Console's main dashboard. */
  TWILIO_ACCOUNT_SID?: string;
  TWILIO_AUTH_TOKEN?: string;
  /** Verify Service SID (VA…) created for Zynalive in the Twilio console. */
  TWILIO_VERIFY_SERVICE_SID: string;
};
export type Vars = { userId: string };
