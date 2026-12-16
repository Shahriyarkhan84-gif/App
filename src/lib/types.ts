import { brand } from './brand';

export type AppRole = 'USER' | 'HOST' | 'AGENCY_MEMBER' | 'AGENCY_ADMIN' | 'OWNER_ADMIN' | 'SUPER_ADMIN';

export type Profile = {
  id: string;
  /** Public 8-digit ID, assigned by the database at sign-up. */
  user_number: number;
  /** Set by the database when the user passes host verification (Host badge). */
  verified_at: string | null;
  /** Owner's blue tick (separate from the Didit Host badge). */
  owner_verified_at?: string | null;
  username: string | null;
  display_name: string | null;
  avatar_url: string | null;
  bio: string | null;
  country: string | null;
  signup_country?: string | null;
  language: string;
  role: AppRole;
  status: 'active' | 'restricted' | 'banned';
  status_until: string | null;
  /** Profile frame being worn (bought with coins; see frame_catalog). */
  active_frame_id?: string | null;
  /** When the account was created (shown as "Joined" on the profile). */
  created_at?: string;
  /** Settings → Privacy: who may start a direct message (enforced by send_direct_message). */
  who_can_message?: 'everyone' | 'followers' | 'nobody';
  /** Settings → Privacy: keep this person's lives out of other people's Nearby feed. */
  hide_from_nearby?: boolean;
  /** Settings → Privacy: don't show this person's country on their profile or live card. */
  hide_location?: boolean;
  /** Settings → Privacy: messages from people they don't follow go to "Message requests". */
  message_requests?: boolean;
  /** Settings → Privacy: only hosts they follow can invite them to a PK battle. */
  pk_invites_followers_only?: boolean;
  /** Birthday check result (the date itself stays server-side). Under-18s are restricted. */
  age_check?: 'unknown' | 'adult' | 'minor';
  /** Topics picked after sign-up; Discover shows these first. */
  interests?: string[];
};

export type Room = {
  id: string;
  host_id: string;
  title: string;
  category: string;
  cover_url: string | null;
  status: 'offline' | 'live';
  updated_at?: string;
  viewer_count: number;
  current_stream_id: string | null;
  current_battle_id: string | null;
  /** No-face rule paused the live (not in ROOM_SELECT: read separately, arrives with realtime). */
  host_paused?: boolean;
  /** 'live' (solo) or a 'voice' / 'video' party. */
  mode?: string | null;
  /** Voice party seat layout the host chose: 'spotlight' or 'round'. */
  party_layout?: string | null;
  host?: Pick<Profile, 'id' | 'display_name' | 'username' | 'avatar_url' | 'country' | 'verified_at' | 'owner_verified_at' | 'role'> | null;
};

export type PkBattle = {
  id: string;
  room_a_id: string;
  room_b_id: string;
  status: 'invited' | 'live' | 'declined' | 'cancelled' | 'ended';
  score_a: number;
  score_b: number;
  winner_room_id: string | null;
  invited_at: string;
  started_at: string | null;
  ends_at: string | null;
  ended_at: string | null;
};

export type ChatMessage = {
  id: number;
  room_id: string;
  sender_id: string;
  body: string;
  status: 'visible' | 'hidden';
  /** 'system': a server line (joined / muted by / kicked by). Missing on old rows = chat. */
  kind?: 'chat' | 'system';
  created_at: string;
  sender?: Pick<Profile, 'display_name' | 'username' | 'avatar_url'> | null;
};

export type GiftItem = { id: number; name: string; icon: string; image?: string | null; coin_price: number; category?: string | null; section?: string | null };

export type CoinPackage = { id: number; name: string; coins: number; price_minor: number; currency: string; store_product_id?: string | null };

// rooms.host_id -> hosts.user_id -> profiles.id
export const ROOM_SELECT =
  'id,host_id,title,category,cover_url,status,viewer_count,current_stream_id,current_battle_id,updated_at,mode,party_layout,hostRow:hosts(profile:profiles(id,display_name,username,avatar_url,country,verified_at,owner_verified_at,role))';

type RawRoom = Omit<Room, 'host'> & { hostRow?: { profile: Room['host'] } | null };

export function normalizeRoom(raw: RawRoom): Room {
  const { hostRow, ...room } = raw;
  return { ...room, host: hostRow?.profile ?? null };
}

export function normalizeRooms(raw: unknown): Room[] {
  return ((raw ?? []) as RawRoom[]).map(normalizeRoom);
}

export function displayName(p?: { display_name?: string | null; username?: string | null } | null) {
  return p?.display_name || (p?.username ? `@${p.username}` : `${brand.name} user`);
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/** True for a well-formed UUID string. Use before splicing a route param into a PostgREST `.or()` filter string. */
export function isUuid(v: unknown): v is string {
  return typeof v === 'string' && UUID_RE.test(v);
}

const CURRENCY_SYMBOL: Record<string, string> = { PKR: 'Rs', INR: '₹', BDT: '৳', USD: '$', GBP: '£', AED: 'AED' };
// Regional prices are whole rupees/taka; dollar-style prices keep their cents (1.99).
const WHOLE_UNIT = new Set(['PKR', 'INR', 'BDT', 'NPR', 'IDR']);

export function formatMoney(minor: number, currency: string) {
  const code = currency.toUpperCase();
  const digits = WHOLE_UNIT.has(code) || minor % 100 === 0 ? 0 : 2;
  const amount = (minor / 100).toLocaleString(undefined, { minimumFractionDigits: digits, maximumFractionDigits: digits });
  const symbol = CURRENCY_SYMBOL[code] ?? code;
  return symbol.length === 1 ? `${symbol}${amount}` : `${symbol} ${amount}`;
}

export const CATEGORIES = ['chat', 'music', 'gaming', 'talent', 'education', 'other'] as const;
export type Category = (typeof CATEGORIES)[number];
export const categoryLabel = (c: string) => c.charAt(0).toUpperCase() + c.slice(1);

/** Where a room opens: party rooms have their own screen (seats), solo lives the live screen. */
export function roomHref(room: { id: string; mode?: string | null }) {
  return room.mode === 'voice' || room.mode === 'video'
    ? ({ pathname: '/party/[roomId]', params: { roomId: room.id } } as const)
    : ({ pathname: '/live/[roomId]', params: { roomId: room.id } } as const);
}
