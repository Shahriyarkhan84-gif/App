import { useAsync } from './hooks';
import { env } from './env';

type AnimationEntry = { id: string; etag: string };

async function fetchGiftAnimations(): Promise<Record<string, string>> {
  if (!env.cfApiUrl) return {};
  const base = env.cfApiUrl.replace(/\/$/, '');
  try {
    const res = await fetch(`${base}/v1/public/animations/gift`);
    if (!res.ok) return {};
    const rows = (await res.json()) as AnimationEntry[];
    const out: Record<string, string> = {};
    for (const r of rows) out[r.id] = `${base}/media/animations/gift/${r.id}?v=${encodeURIComponent(r.etag)}`;
    return out;
  } catch {
    return {};
  }
}

/**
 * Which gifts have an animated clip right now, keyed by gift_catalog.image, each mapped to its
 * versioned clip URL — fetched once from the Cloudflare Animation API and cached like
 * gift-catalog (owner, 20 Dec 2026: gifts are the first thing to use it; see
 * docs/CLOUDFLARE_MIGRATION.md). Empty — not an error — when the feature isn't configured yet, a
 * gift has no clip, or the catalog can't be reached; callers (GiftIcon via BigGiftBurst/
 * GiftToasts) just fall back to the static picture.
 */
export function useGiftAnimations(): Record<string, string> {
  const { data } = useAsync(fetchGiftAnimations, [], 'gift-animations');
  return data ?? {};
}
