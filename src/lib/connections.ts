/** Friends = people you follow who follow you back (the same rule as on profiles). */
export type ConnectionTab = 'friends' | 'followers' | 'following';

export const CONNECTION_TABS: readonly { id: ConnectionTab; label: string }[] = [
  { id: 'friends', label: 'Friends' },
  { id: 'followers', label: 'Followers' },
  { id: 'following', label: 'Following' },
];

export function isConnectionTab(v: unknown): v is ConnectionTab {
  return v === 'friends' || v === 'followers' || v === 'following';
}

/** Splits the two follow lists (newest first) into the three tabs; friends keep the "following" order. */
export function splitConnections(followerIds: string[], followingIds: string[]) {
  const followers = new Set(followerIds);
  return {
    followers: followerIds,
    following: followingIds,
    friends: followingIds.filter((id) => followers.has(id)),
  };
}
