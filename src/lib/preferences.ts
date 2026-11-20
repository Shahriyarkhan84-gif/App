import AsyncStorage from '@react-native-async-storage/async-storage';
import { useSyncExternalStore } from 'react';

/**
 * Settings saved on this device (Settings → Dark mode, Video quality; owner, 20 Nov 2026).
 * Kept in memory and in AsyncStorage; screens re-render when a value changes.
 */
export type ThemeMode = 'light' | 'dark' | 'system';
export type VideoQuality = 'auto' | 'high' | 'saver';
export type Preferences = { themeMode: ThemeMode; videoQuality: VideoQuality };

const KEY = 'zl.preferences.v1';
// Light is the owner's chosen look (Clean Daylight); Auto picks the video size from the screen and connection.
export const DEFAULT_PREFERENCES: Preferences = { themeMode: 'light', videoQuality: 'auto' };

let current: Preferences = DEFAULT_PREFERENCES;
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());

// Read once at start-up; until then the defaults apply.
void AsyncStorage.getItem(KEY)
  .then((raw) => {
    if (!raw) return;
    const saved = JSON.parse(raw) as Partial<Preferences>;
    current = {
      themeMode: saved.themeMode === 'dark' || saved.themeMode === 'system' || saved.themeMode === 'light' ? saved.themeMode : current.themeMode,
      videoQuality: saved.videoQuality === 'high' || saved.videoQuality === 'saver' || saved.videoQuality === 'auto' ? saved.videoQuality : current.videoQuality,
    };
    emit();
  })
  .catch(() => {});

export function setPreference<K extends keyof Preferences>(key: K, value: Preferences[K]) {
  current = { ...current, [key]: value };
  emit();
  AsyncStorage.setItem(KEY, JSON.stringify(current)).catch(() => {});
}

function subscribe(l: () => void) {
  listeners.add(l);
  return () => {
    listeners.delete(l);
  };
}

export function usePreference<K extends keyof Preferences>(key: K): Preferences[K] {
  return useSyncExternalStore(subscribe, () => current[key], () => current[key]);
}

/** LiveKit's adaptive-stream setting for the chosen video quality (what this phone downloads). */
export function adaptiveStreamFor(quality: VideoQuality, native: boolean) {
  if (quality === 'high') return false; // always the full-size stream
  if (quality === 'saver') return { pixelDensity: 1 }; // smaller layers, less data
  return native ? { pixelDensity: 'screen' as const } : true;
}
