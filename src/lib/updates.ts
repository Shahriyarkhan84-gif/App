import * as Updates from 'expo-updates';
import { useEffect } from 'react';
import { AppState } from 'react-native';

/**
 * Applies a new over-the-air update as soon as one is published, instead of waiting for the app to
 * be closed and opened twice: checks when the app starts and whenever it comes back to the
 * foreground (at most every 2 minutes), downloads it and reloads. Phones only, never in development.
 */
export function useAutoUpdate() {
  useEffect(() => {
    if (__DEV__ || !Updates.isEnabled) return;
    let busy = false;
    let last = 0;
    const check = async () => {
      if (busy || Date.now() - last < 120_000) return;
      busy = true;
      last = Date.now();
      try {
        const res = await Updates.checkForUpdateAsync();
        if (res.isAvailable) {
          await Updates.fetchUpdateAsync();
          await Updates.reloadAsync();
        }
      } catch {
        // Offline or the update server is unreachable: try again next time.
      } finally {
        busy = false;
      }
    };
    void check();
    const sub = AppState.addEventListener('change', (s) => { if (s === 'active') void check(); });
    return () => sub.remove();
  }, []);
}
