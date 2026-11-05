import { hasMessage, t } from './i18n';
import { U } from './brand';

// Maps server error codes (RPC exceptions and edge-function error.code) to
// user-facing copy. Unknown errors get a generic message; details stay server-side.
const MESSAGES: Record<string, string> = {
  not_authenticated: 'Please sign in again.',
  forbidden: "You don't have permission to do that.",
  account_restricted: 'Your account is currently restricted.',
  insufficient_coins: `You don't have enough ${U.spend}.`,
  wallet_frozen: `Your ${U.spend} are on hold while a payment is reviewed.`,
  room_not_live: 'This room is no longer live.',
  round_closed: 'Time is up for this round. Pick again in the next one.',
  invalid_seat: 'Pick X, Y or Z.',
  one_seat_per_round: 'You already picked a seat this round. Add more to the same one, or wait for the next round.',
  bet_limit: 'That is the most you can put on one round (100,000).',
  insufficient_points: "You don't have enough game points. You get a free top-up to 50,000 every day.",
  banned_from_room: "You can't join this room.",
  cannot_gift_self: "You can't send gifts to yourself.",
  muted_in_room: "You're muted in this room.",
  slow_down: "You're sending messages too fast.",
  wait_for_reply: 'Wait for a reply before sending more. You can message people more freely once they reply or follow you.',
  duplicate_message: 'You just sent that.',
  message_blocked: "That message isn't allowed.",
  invalid_length: 'Message is too long.',
  not_a_host: 'Become a host first.',
  already_has_agency: "You're already in an agency. Contact support to move.",
  id_not_verified: 'Verify your ID first (the host check), then you can ask for an agency.',
  age_check_required: 'Add your birth date first. Agencies are for people 18 or older.',
  already_runs_agency: 'You already run an agency.',
  agency_request_pending: 'Your agency request is already being reviewed.',
  invalid_agency_name: 'Give your agency a name (2 to 80 letters).',
  invalid_whatsapp: 'Enter a WhatsApp number with 10 to 15 digits.',
  invalid_city: 'Enter your city.',
  request_not_pending: 'This request was already handled.',
  invalid_status: "That status isn't allowed.",
  agency_not_found: 'That agency no longer exists.',
  reason_required: 'Write a short reason (the person sees it).',
  not_restricted: 'This account isn\'t restricted.',
  invalid_currency: 'Use a 3-letter currency code, like PKR.',
  invalid_icon: 'Add an icon (one emoji).',
  invalid_id: 'Use 2–40 lowercase letters, numbers or _.',
  invalid_style: 'Colours must be hex codes like #FFC24B.',
  invalid_term: 'Use 2–60 characters.',
  invalid_action: 'Pick mask or block.',
  reply_required: 'Write a reply first.',
  reply_too_long: 'Keep the reply under 4,000 characters.',
  not_a_reseller: 'Only active official resellers can do this.',
  invalid_amount: 'Enter a valid amount.',
  insufficient_stock: `Not enough ${U.spend} in stock.`,
  insufficient_balance: `Not enough ${U.spend} in the agency balance.`,
  invalid_ref: 'Enter the payout reference.',
  agency_inactive: 'This agency is suspended.',
  cannot_send_to_self: `You can't send ${U.spend} to yourself.`,
  recipient_restricted: 'This account can\'t receive diamonds right now.',
  withdrawals_not_configured: 'Withdrawals open soon — the payout rate is being finalised.',
  below_minimum: 'Amount is below the minimum withdrawal.',
  insufficient_earnings: `You don't have that many withdrawable ${U.earn}. New gift earnings unlock after a short safety hold.`,
  withdrawals_unavailable: 'Withdrawals are not available in your region yet.',
  invalid_payout_method: 'Check the payout account number and try again.',
  must_follow_host: 'Only people who follow you can be room admins.',
  invalid_admin: "You can't make yourself a room admin.",
  application_required: 'Submit your host application with your agency code first.',
  not_a_party: 'This room is not a party right now.',
  already_live: 'End your live first, then change the room type.',
  seats_full: 'All seats are taken.',
  no_request: 'That person is no longer asking for a seat.',
  not_seated: "You're not on a seat.",
  host_has_seat: 'You already have the host seat.',
  room_admin_limit: 'A room can have at most 5 admins.',
  cannot_moderate_host: "You can't moderate the host.",
  cannot_moderate_admin: 'Only the host can moderate room admins.',
  rate_limited: 'Too many requests — try again in a minute.',
  blocked: "You can't message this person.",
  messages_off: "This person isn't accepting messages.",
  messages_followers_only: 'This person only accepts messages from people they follow.',
  not_mutable: "These notices can't be switched off.",
  pk_invites_followers_only: 'This host only accepts PK invites from people they follow.',
  invalid_birth_date: 'Enter your real date of birth.',
  birth_date_already_set: 'Your birthday is already saved. Contact support to correct it.',
  under_18: 'You need to be 18 or older.',
  chat_off: 'The host turned comments off.',
  chat_followers_only: 'Only followers of the host can comment. Follow to join in.',
  chat_slow_mode: 'Slow mode is on. Wait a few seconds before commenting again.',
  invalid_sticker: 'Pick one of the stickers.',
  invalid_minutes: 'Pick 10, 30 or 60 minutes.',
  invalid_setting: 'That setting isn’t available.',
  in_pk_battle: "The host is in a PK battle. Try again when it ends.",
  payment_not_refundable: 'This purchase cannot be refunded.',
  not_configured: 'This feature is not configured yet.',
  verification_required: 'Verify your identity first (Go live tab → Verify identity).',
  agency_code_required: 'Enter your agency code.',
  invalid_agency_code: 'That agency code was not found. Check the 4 digits with your agency.',
  not_agency_member: "You're not part of an agency.",
  user_not_found: 'No user with that ID.',
  already_in_agency: 'That user already belongs to an agency.',
  invalid_period: 'Unknown period.',
  cover_required: 'Add a cover picture to go live.',
  invalid_cover: 'That picture could not be used. Try another one.',
  invalid_avatar: 'That picture could not be used. Try another one.',
  agency_code_permanent: 'Agency codes are permanent and cannot be changed.',
  invalid_phone: 'Enter a valid mobile number, e.g. 300 1234567.',
  invalid_cnic: 'CNIC number must be 13 digits.',
  invalid_name: 'Enter your full name as on your CNIC.',
  missing_photo: 'Add all three photos.',
  photo_too_large: 'A photo is too large. Retake it and try again.',
  invalid_photo: 'Use a JPEG, PNG or WebP photo.',
  withdrawal_pending: 'You have a withdrawal in progress. Wait for it to be paid or rejected, then try again.',
  auth_provider_error: 'Could not finish deleting your sign-in. Please try again.',
  already_verified: "You're already verified.",
  verification_in_review: 'Your verification is being reviewed.',
  verification_unavailable: 'Verification is temporarily unavailable. Please try again.',
  not_live: 'Go live first to start a battle.',
  invalid_target: 'Pick a host to battle.',
  target_not_live: "That host isn't live right now.",
  cannot_battle_self: "You can't battle your own room.",
  already_in_battle: "You're already in a battle.",
  target_already_in_battle: 'That host is already in a battle.',
  not_invitable: "This invite isn't pending anymore.",
  uploads_disabled: 'Video uploads are temporarily unavailable.',
  invalid_format: 'Use an MP4, MOV, M4V, WebM or MKV video.',
  title_required: 'Add a title.',
  invalid_visibility: 'Choose Public or Unlisted.',
  too_many_pending: 'Wait for your other uploads to finish processing first.',
  already_submitted: 'This video is already uploaded.',
  upload_missing: 'The upload did not finish. Try again.',
  not_found: 'That could not be found.',
  room_not_found: 'This room no longer exists.',
  not_verified: 'Verify this ID first, then pin it.',
  not_pinned: 'Pin this ID to Home first.',
  pin_limit: 'Home can show up to 27 pinned IDs. Unpin one first.',
  invalid_request: 'Something was missing from that request. Please update the app and try again.',
  connection_lost: 'The connection to the stream was lost.',
  too_long: 'That video is longer than the limit.',
  file_too_large: 'That video is larger than the limit.',
  invalid_package: `That ${U.spendOne} package is not available in your region.`,
  payment_processing: `Your payment went through and is being confirmed. Your ${U.spend} will appear in a moment.`,
  invalid_purchase: "We couldn't confirm that purchase with the store. If you were charged, it's refunded automatically or you can ask the store for a refund.",
  purchase_not_paid: "The store hasn't completed this payment, so nothing was added.",
  purchase_not_yours: 'This purchase was made from a different account.',
  test_purchase: `Test purchases don't add real ${U.spend}.`,
  checkout_in_progress: 'You already started this purchase. Finish it on the payment page you opened, or try again in 30 minutes.',
  invalid_region: 'Unknown region.',
  invalid_rewards: 'Check the rewards: each needs a rank range and a description.',
  invalid_gift: 'That gift is not available.',
  invalid_frame: 'That frame is not available.',
  already_owned: 'You already own this frame.',
  frame_not_owned: 'Buy this frame first, or it has expired.',
  invalid_schedule: 'The event must end after it starts, in the future.',
  event_locked: 'Running or finished events cannot be edited.',
  event_not_ended: 'The event has not ended yet.',
  not_finalizable: 'This event is already finalized or cancelled.',
};

export function errorCode(e: unknown): string {
  if (e && typeof e === 'object') {
    const anyE = e as { code?: string; message?: string; context?: unknown };
    if (anyE.message && anyE.message in MESSAGES) return anyE.message;
    if (anyE.code && anyE.code in MESSAGES) return anyE.code;
  }
  return 'unknown';
}

/**
 * Short technical reason for an error we have no friendly copy for (e.g. "TypeError: Load failed",
 * "PGRST301"), shown in small print under the generic message so a screenshot says what failed.
 * Null when the friendly message already explains it.
 */
export function errorDetail(e: unknown): string | null {
  if (errorCode(e) !== 'unknown' || !e) return null;
  const anyE = e as { name?: string; code?: string; message?: string; status?: number };
  const parts = [anyE.status ? `HTTP ${anyE.status}` : undefined, anyE.code, anyE.name && anyE.name !== 'Error' ? anyE.name : undefined, anyE.message ?? (typeof e === 'string' ? e : undefined)];
  const text = parts.filter(Boolean).join(': ').replace(/\s+/g, ' ').trim();
  return text ? text.slice(0, 160) : null;
}

/** User-facing copy in the current language (English where a code has no translation yet). */
export function friendlyError(e: unknown): string {
  const code = errorCode(e);
  const key = `error.${code}`;
  if (hasMessage(key)) return t(key);
  return MESSAGES[code] ?? t('error.generic');
}
