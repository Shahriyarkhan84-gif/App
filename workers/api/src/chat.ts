// Phase 2 of the Cloudflare move (docs/CLOUDFLARE_MIGRATION.md): chat (DMs, live-room chat) over
// Durable Objects + WebSockets, replacing Supabase Realtime for these two surfaces. Each Durable
// Object holds the live in-memory fanout for one room's chat or one DM thread; every sent message
// is also persisted to D1 (0004_chat.sql) so history reads the same way the app does today
// (ChatPanel/ChatScreen: load recent rows over REST, then stream new ones).
//
// Auth is checked once, in the Worker (index.ts), before the request ever reaches a Durable
// Object: the verified Clerk user id is passed in on the internal fetch, never trusted from the
// object's own request. A Durable Object has no row-level security of its own, same caveat as D1.
import type { Env } from './env';
import { messageBody } from './chatValidate';

type OutMessage =
  | { type: 'message'; id: number; sender_id: string; body: string; created_at: string }
  | { type: 'error'; code: string };

function closeWithError(ws: WebSocket, code: string) {
  ws.send(JSON.stringify({ type: 'error', code } satisfies OutMessage));
  ws.close(1008, code);
}

abstract class FanoutDO implements DurableObject {
  protected sockets = new Map<WebSocket, string>(); // socket -> userId

  constructor(protected state: DurableObjectState, protected env: Env) {}

  protected broadcast(msg: OutMessage, exceptUserId?: string) {
    const body = JSON.stringify(msg);
    for (const [ws, userId] of this.sockets) {
      if (userId === exceptUserId) continue;
      try { ws.send(body); } catch { /* socket gone; cleaned up on its own close/error event */ }
    }
  }

  /** Validates the sender is allowed to post here (room membership, block check, etc.) and
   * returns nothing on success; throws a `{ code }`-shaped error to refuse. Implemented per
   * subclass since the rule differs between a room and a DM thread. */
  protected abstract authorizeSend(userId: string): Promise<void>;
  /** Persists one message to D1 and returns the row as the clients will see it. */
  protected abstract persist(userId: string, body: string): Promise<OutMessage & { type: 'message' }>;

  async fetch(request: Request): Promise<Response> {
    const userId = request.headers.get('X-Zynalive-User');
    if (!userId) return new Response('missing user', { status: 400 });
    const pair = new WebSocketPair();
    const [client, server] = [pair[0], pair[1]];
    server.accept();
    this.sockets.set(server, userId);

    server.addEventListener('message', (ev) => {
      void (async () => {
        try {
          const data = typeof ev.data === 'string' ? JSON.parse(ev.data) : null;
          if (!data || data.type !== 'send') return;
          await this.authorizeSend(userId);
          const body = messageBody(data.body);
          const row = await this.persist(userId, body);
          this.broadcast(row);
        } catch (e) {
          const code = (e as { code?: string })?.code ?? 'send_failed';
          closeWithError(server, code);
        }
      })();
    });
    const cleanup = () => this.sockets.delete(server);
    server.addEventListener('close', cleanup);
    server.addEventListener('error', cleanup);

    return new Response(null, { status: 101, webSocket: client });
  }
}

/** One instance per live room (`idFromName(roomId)`). Posting requires the room to currently be
 * live -- matching ChatPanel's own behavior (no chat once the live ends, started fresh on the
 * next one). Moderation (mute/kick/room-admin) is Phase 3 scope: every signed-in, active,
 * non-banned user may post here for now -- see 0004_chat.sql's header note. */
export class ChatRoomDO extends FanoutDO {
  private roomId: string | null = null;

  protected async authorizeSend(userId: string): Promise<void> {
    if (!this.roomId) throw { code: 'room_unknown' };
    const room = await this.env.DB.prepare("SELECT status FROM rooms WHERE id = ?").bind(this.roomId).first<{ status: string }>();
    if (room?.status !== 'live') throw { code: 'room_not_live' };
    const profile = await this.env.DB.prepare("SELECT status, deleted_at FROM profiles WHERE id = ?").bind(userId).first<{ status: string; deleted_at: string | null }>();
    if (!profile || profile.deleted_at || profile.status === 'banned') throw { code: 'account_restricted' };
  }

  protected async persist(userId: string, body: string) {
    const row = await this.env.DB.prepare(
      "INSERT INTO messages (room_id, sender_id, body) VALUES (?, ?, ?) RETURNING id, sender_id, body, created_at",
    ).bind(this.roomId, userId, body).first<{ id: number; sender_id: string; body: string; created_at: string }>();
    return { type: 'message' as const, ...row! };
  }

  async fetch(request: Request): Promise<Response> {
    this.roomId = new URL(request.url).searchParams.get('room_id');
    return super.fetch(request);
  }
}

/** One instance per unordered pair of users (`idFromName(dmThreadName(a, b))`), so both
 * participants land on the same object. Refuses to deliver if either side has blocked the
 * other -- same invariant as the Supabase `send_direct_message` RPC and ChatScreen's own
 * up-front block check today. */
export class DmThreadDO extends FanoutDO {
  private a: string | null = null;
  private b: string | null = null;

  protected async authorizeSend(userId: string): Promise<void> {
    if (!this.a || !this.b) throw { code: 'thread_unknown' };
    const other = userId === this.a ? this.b : this.a;
    const profile = await this.env.DB.prepare("SELECT status, deleted_at, who_can_message, message_requests FROM profiles WHERE id = ?").bind(other).first<{ status: string; deleted_at: string | null }>();
    if (!profile || profile.deleted_at || profile.status === 'banned') throw { code: 'account_restricted' };
    const blocked = await this.env.DB.prepare(
      'SELECT 1 FROM user_blocks WHERE (blocker_id = ? AND blocked_id = ?) OR (blocker_id = ? AND blocked_id = ?)',
    ).bind(userId, other, other, userId).first();
    if (blocked) throw { code: 'blocked' };
  }

  protected async persist(userId: string, body: string) {
    if (!this.a || !this.b) throw { code: 'thread_unknown' };
    const recipient = userId === this.a ? this.b : this.a;
    const row = await this.env.DB.prepare(
      'INSERT INTO direct_messages (sender_id, recipient_id, body) VALUES (?, ?, ?) RETURNING id, sender_id, body, created_at',
    ).bind(userId, recipient, body).first<{ id: number; sender_id: string; body: string; created_at: string }>();
    return { type: 'message' as const, ...row! };
  }

  async fetch(request: Request): Promise<Response> {
    const url = new URL(request.url);
    this.a = url.searchParams.get('a');
    this.b = url.searchParams.get('b');
    return super.fetch(request);
  }
}
