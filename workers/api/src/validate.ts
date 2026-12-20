import { ApiError } from './errors';

const LANGS = ['en', 'ur', 'hi', 'bn'] as const;
const WHO = ['everyone', 'followers', 'nobody'] as const;

/** Fields a user may change on their own profile. Role, status, numbers and verification never come from the app. */
export type ProfilePatch = Partial<{ display_name: string; bio: string | null; language: string; who_can_message: string;
  hide_from_nearby: boolean; hide_location: boolean; message_requests: boolean; pk_invites_followers_only: boolean; interests: string[] }>;

export function profilePatch(body: unknown): ProfilePatch {
  if (!body || typeof body !== 'object' || Array.isArray(body)) throw new ApiError(400, 'invalid_request');
  const b = body as Record<string, unknown>, out: ProfilePatch = {};
  for (const k of Object.keys(b)) {
    const v = b[k];
    switch (k) {
      case 'display_name': { const s = typeof v === 'string' ? v.trim() : ''; if (s.length < 1 || s.length > 30) throw new ApiError(400, 'invalid_display_name'); out.display_name = s; break; }
      case 'bio': { if (v === null) { out.bio = null; break; } if (typeof v !== 'string' || v.length > 300) throw new ApiError(400, 'invalid_bio'); out.bio = v; break; }
      case 'language': if (!LANGS.includes(v as never)) throw new ApiError(400, 'invalid_language'); out.language = v as string; break;
      case 'who_can_message': if (!WHO.includes(v as never)) throw new ApiError(400, 'invalid_who_can_message'); out.who_can_message = v as string; break;
      case 'hide_from_nearby': case 'hide_location': case 'message_requests': case 'pk_invites_followers_only':
        if (typeof v !== 'boolean') throw new ApiError(400, `invalid_${k}`); out[k] = v; break;
      case 'interests':
        if (!Array.isArray(v) || v.length > 10 || v.some((x) => typeof x !== 'string' || x.length < 1 || x.length > 20)) throw new ApiError(400, 'invalid_interests');
        out.interests = v as string[]; break;
      default: throw new ApiError(400, 'field_not_allowed', `${k} cannot be changed here`);
    }
  }
  if (Object.keys(out).length === 0) throw new ApiError(400, 'invalid_request');
  return out;
}

const IMAGE_TYPES: Record<string, string> = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp' };
export const MAX_IMAGE_BYTES = 5 * 1024 * 1024;

/** A category or clip id in the animation catalog (e.g. "gift", "g01"). Throws on anything else. */
export function animationSlug(s: string, what: 'category' | 'id'): string {
  if (!/^[a-z][a-z0-9_-]{0,39}$/.test(s)) throw new ApiError(400, `invalid_${what}`);
  return s;
}

/** R2 key for a user's upload, always inside their own folder. Throws for a bad type or size. */
export function uploadKey(kind: 'avatars' | 'photos', userId: string, contentType: string | null, size: number, id: string): string {
  if (!/^[A-Za-z0-9_-]{1,64}$/.test(userId)) throw new ApiError(400, 'invalid_user');
  const ext = IMAGE_TYPES[(contentType ?? '').split(';')[0].trim().toLowerCase()];
  if (!ext) throw new ApiError(415, 'unsupported_type', 'Use a JPG, PNG or WebP image');
  if (!(size > 0)) throw new ApiError(400, 'empty_file');
  if (size > MAX_IMAGE_BYTES) throw new ApiError(413, 'file_too_large', 'Images can be up to 5 MB');
  return `${kind}/${userId}/${id}.${ext}`;
}
