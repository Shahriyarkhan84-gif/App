// Which catalogue gifts a viewer sees: the same rule as the "gift catalog" RLS policy
// (regions is null = everywhere). Presentation only; send_gift() still sets the price.
export async function giftsForViewer<T extends { regions: string[] | null }>(
  gifts: T[],
  viewerRegion: () => Promise<string>,
): Promise<T[]> {
  if (!gifts.some((g) => g.regions)) return gifts; // nothing limited: skip the region lookup
  const region = await viewerRegion();
  return gifts.filter((g) => !g.regions || g.regions.includes(region));
}
