import { act, renderHook } from '@testing-library/react-native';

import { adaptiveStreamFor, DEFAULT_PREFERENCES, setPreference, usePreference } from '../preferences';

describe('device preferences', () => {
  it('starts light with auto video', () => {
    expect(DEFAULT_PREFERENCES).toEqual({ themeMode: 'light', videoQuality: 'auto' });
  });

  it('re-renders screens when a setting changes', async () => {
    const { result } = await renderHook(() => usePreference('videoQuality'));
    await act(async () => setPreference('videoQuality', 'saver'));
    expect(result.current).toBe('saver');
    await act(async () => setPreference('videoQuality', 'auto'));
  });

  it('maps video quality to the live player setting', () => {
    expect(adaptiveStreamFor('high', true)).toBe(false);
    expect(adaptiveStreamFor('saver', false)).toEqual({ pixelDensity: 1 });
    expect(adaptiveStreamFor('auto', true)).toEqual({ pixelDensity: 'screen' });
    expect(adaptiveStreamFor('auto', false)).toBe(true);
  });
});
