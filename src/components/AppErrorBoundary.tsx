import { ErrorBoundary as RouterErrorBoundary, type ErrorBoundaryProps } from 'expo-router';
import { useEffect, useState } from 'react';
import { ActivityIndicator, Platform, Pressable, Text, View } from 'react-native';

import { hardReload, isStaleChunkError, reloadForNewVersion } from '@/lib/staleChunk';

/**
 * Root error screen. On the website, "Loading module …/live-<hash>.js failed" means a new version went
 * live while this page was open: load the new version (once by itself; after that with a Reload button)
 * instead of showing "Something went wrong". Other errors get Expo Router's usual screen with Retry.
 */
export function AppErrorBoundary(props: ErrorBoundaryProps) {
  const stale = Platform.OS === 'web' && isStaleChunkError(props.error);
  const [gaveUp, setGaveUp] = useState(false);
  useEffect(() => {
    if (!stale) return;
    const t = setTimeout(() => { if (!reloadForNewVersion()) setGaveUp(true); }, 0);
    return () => clearTimeout(t);
  }, [stale]);
  if (!stale) return <RouterErrorBoundary {...props} />;
  return (
    <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', gap: 16, padding: 24, backgroundColor: '#05070D' }}>
      {gaveUp ? (
        <>
          <Text style={{ color: '#fff', fontSize: 20, fontWeight: '700', textAlign: 'center' }}>A new version of Zynalive is ready</Text>
          <Text style={{ color: 'rgba(255,255,255,0.7)', fontSize: 14, textAlign: 'center' }}>Reload to keep going. If it keeps showing, check your internet connection.</Text>
          <Pressable onPress={() => hardReload()} accessibilityRole="button"
            style={{ backgroundColor: '#5EEAD4', paddingHorizontal: 28, paddingVertical: 12, borderRadius: 24 }}>
            <Text style={{ color: '#05070D', fontWeight: '800', fontSize: 15 }}>Reload</Text>
          </Pressable>
        </>
      ) : (
        <ActivityIndicator color="#5EEAD4" accessibilityLabel="Loading the new version" />
      )}
    </View>
  );
}
