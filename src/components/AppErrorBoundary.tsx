import { ErrorBoundary as RouterErrorBoundary, type ErrorBoundaryProps } from 'expo-router';
import { useEffect, useState } from 'react';
import { ActivityIndicator, Platform, View } from 'react-native';

import { isStaleChunkError, reloadForNewVersion } from '@/lib/staleChunk';

/**
 * Root error screen. On the website, "Loading module …settings-<hash>.js failed" means a new version
 * went live while this page was open: reload once onto it instead of showing "Something went wrong".
 * Anything else (or a second failure within a minute) shows Expo Router's usual error screen with Retry.
 */
export function AppErrorBoundary(props: ErrorBoundaryProps) {
  const [reloading] = useState(() => Platform.OS === 'web' && isStaleChunkError(props.error));
  const [gaveUp, setGaveUp] = useState(false);
  useEffect(() => {
    if (!reloading) return;
    const t = setTimeout(() => { if (!reloadForNewVersion()) setGaveUp(true); }, 0);
    return () => clearTimeout(t);
  }, [reloading]);
  if (reloading && !gaveUp) {
    return <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: '#05070D' }}><ActivityIndicator color="#5EEAD4" /></View>;
  }
  return <RouterErrorBoundary {...props} />;
}
