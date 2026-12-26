// Every query here is a SELECT — this Worker has no write path. The D1 binding itself can't be
// scoped to read-only, so that boundary is enforced by code review and test/db.test.ts's
// no-writes check, not by a database permission.
import type { Env } from './env';

const PUBLIC_PROFILE =
  'id, user_number, username, display_name, avatar_url, bio, CASE WHEN hide_location = 1 THEN NULL ELSE country END AS country, verified_at IS NOT NULL AS verified, is_official, created_at';

export async function profileByNumber(db: Env['DB'], userNumber: number) {
  return db
    .prepare(
      `SELECT ${PUBLIC_PROFILE},
        (SELECT COUNT(*) FROM follows WHERE followee_id = profiles.id) AS followers,
        (SELECT COUNT(*) FROM follows WHERE follower_id = profiles.id) AS following
      FROM profiles WHERE user_number = ? AND deleted_at IS NULL AND status <> 'banned'`,
    )
    .bind(userNumber)
    .first();
}

export async function myProfile(db: Env['DB'], userId: string) {
  return db.prepare('SELECT * FROM profiles WHERE id = ? AND deleted_at IS NULL').bind(userId).first();
}

export async function liveRooms(db: Env['DB'], limit: number) {
  const { results } = await db
    .prepare(
      `SELECT r.id, r.title, r.category, r.cover_url, r.viewer_count, r.mode, p.display_name AS host_name, p.user_number AS host_number
      FROM rooms r JOIN profiles p ON p.id = r.host_id WHERE r.status = 'live' ORDER BY r.viewer_count DESC LIMIT ?`,
    )
    .bind(limit)
    .all();
  return results;
}

export async function giftCatalog(db: Env['DB']) {
  const { results } = await db
    .prepare('SELECT id, name, icon, image, coin_price, category, section, sort, regions FROM gift_catalog WHERE active = 1 ORDER BY sort')
    .all();
  return results;
}
