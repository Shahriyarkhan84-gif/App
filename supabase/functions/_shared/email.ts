import { fetchTimeout } from './http.ts';

/** Sends a transactional email through Resend. No-op (logged) if not configured. */
export async function sendEmail({ to, subject, html }: { to: string; subject: string; html: string }) {
  const apiKey = Deno.env.get('RESEND_API_KEY');
  const from = Deno.env.get('EMAIL_FROM') ?? 'Zynalive <hello@zynalive.example>';
  if (!apiKey) {
    console.warn('RESEND_API_KEY not set; skipping email', subject);
    return;
  }
  const res = await fetchTimeout('https://api.resend.com/emails', {
    method: 'POST',
    headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ from, to, subject, html }),
  }, 8_000);
  if (!res.ok) console.error('Resend failed', res.status);
}

/**
 * Clerk's one-time codes (verification, sign-in and password-reset codes) sent through Resend
 * (owner, 9 Dec 2026: "for OTP sending use Resend … not emails, only OTP"). Only emails that carry a
 * code are sent; every other Clerk email is skipped. When a Clerk email template has
 * "Delivered by Clerk" turned off, Clerk sends an `email.created` webhook with the finished email
 * instead of sending it; we pass it to Resend unchanged. Templates Clerk still delivers itself are
 * skipped, so nobody gets the code twice.
 */
export type ClerkEmail = {
  to_email_address?: string;
  /** Template data; code emails carry the one-time code here. */
  data?: { otp_code?: string | null } | null;
  subject?: string;
  body?: string;
  body_plain?: string;
  delivered_by_clerk?: boolean;
  slug?: string;
};

export function resendFromClerkEmail(e: ClerkEmail | null | undefined): { to: string; subject: string; html: string; text?: string } | null {
  if (!e || e.delivered_by_clerk !== false) return null;
  // Only one-time codes go through Resend (owner: "not emails, only OTP"); any other Clerk email is skipped.
  if (!e.data?.otp_code) return null;
  if (!e.to_email_address || !e.subject || !(e.body || e.body_plain)) return null;
  const html = e.body || `<pre style="font-family:inherit;white-space:pre-wrap">${escapeHtml(e.body_plain ?? '')}</pre>`;
  return { to: e.to_email_address, subject: e.subject, html, ...(e.body_plain ? { text: e.body_plain } : {}) };
}

/**
 * Like sendEmail, but reports failure so the caller can ask the sender to retry. The idempotency key
 * (the webhook's delivery id) stops a retried webhook from sending the same code twice.
 */
export async function sendEmailOrFail(msg: { to: string; subject: string; html: string; text?: string }, idempotencyKey: string): Promise<boolean> {
  const apiKey = Deno.env.get('RESEND_API_KEY');
  const from = Deno.env.get('EMAIL_FROM') ?? 'Zynalive <hello@zynalive.example>';
  if (!apiKey) {
    console.error('RESEND_API_KEY not set; cannot send Clerk email', msg.subject);
    return false;
  }
  const res = await fetchTimeout('https://api.resend.com/emails', {
    method: 'POST',
    headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json', 'Idempotency-Key': idempotencyKey.slice(0, 256) },
    body: JSON.stringify({ from, ...msg }),
  }, 8_000);
  if (!res.ok) console.error('Resend failed', res.status);
  return res.ok;
}

const layout = (body: string) => `
<div style="font-family:-apple-system,Segoe UI,Roboto,sans-serif;max-width:520px;margin:auto;padding:24px;color:#111">
  <div style="font-weight:800;color:#D81E45;font-size:20px;margin-bottom:24px">Zynalive</div>
  ${body}
  <p style="color:#888;font-size:12px;margin-top:32px">You're receiving this because you have a Zynalive account.</p>
</div>`;

export const emails = {
  welcome: (name: string) => ({
    subject: 'Welcome to Zynalive',
    html: layout(`<h2>Welcome${name ? `, ${escapeHtml(name)}` : ''}!</h2>
      <p>Watch live rooms, chat, send gifts — or tap <b>Go live</b> to stream yourself.</p>`),
  }),
};

function escapeHtml(s: string) {
  return s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
}
