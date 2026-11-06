import { type ComponentProps, type ComponentType, lazy, type ReactNode, Suspense } from 'react';
import { ActivityIndicator, View } from 'react-native';

/**
 * Live-room parts, loaded on demand: LiveKit (the biggest library in the app) downloads the first
 * time a live room, party or host live opens, not when the app starts. All parts share one
 * import, so it is a single download that is then cached.
 */
type Parts = typeof import('./LiveKitParts');
const load = () => import('./LiveKitParts');

function part<K extends keyof Parts>(key: K, fallback: ReactNode = null) {
  const Lazy = lazy(async () => ({ default: (await load())[key] as unknown as ComponentType<Record<string, unknown>> }));
  function LivePart(props: ComponentProps<Parts[K]>) {
    return <Suspense fallback={fallback}><Lazy {...(props as Record<string, unknown>)} /></Suspense>;
  }
  LivePart.displayName = `Lazy(${String(key)})`;
  return LivePart;
}

const stageFallback = (
  <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: '#000' }}>
    <ActivityIndicator color="#FFFFFF" />
  </View>
);

export const LiveStage = part('LiveStage', stageFallback);
export const OpponentStage = part('OpponentStage', stageFallback);
export const PartyStage = part('PartyStage', stageFallback);
export const FaceCheck = part('FaceCheck');
export const ConnectionBadge = part('ConnectionBadge');
export const LivePausedCard = part('LivePausedCard');
export const MicOffBanner = part('MicOffBanner');
export const HostDock = part('HostDock');
export const HostToolsCard = part('HostToolsCard');
export const LiveControlPanel = part('LiveControlPanel');
