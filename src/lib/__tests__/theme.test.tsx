import { renderHook } from '@testing-library/react-native';
import * as RN from 'react-native';

import { brand, hasFeature, U, units } from '../brand';
import { appIsDark, brandPalettes, liveColors, useTheme } from '../theme';

const PINK = ['#F48FB8', '#D62872', '#FF7AA2', '#C98CF5', '#9B2FE0'];

describe('useTheme', () => {
  it('is always the brand look (Clean Daylight), whatever the phone setting', async () => {
    jest.spyOn(RN, 'useColorScheme').mockReturnValue('dark');
    const { result } = await renderHook(() => useTheme());
    expect(result.current.scheme).toBe('light');
    expect(appIsDark).toBe(false);
    expect(result.current.c.background).toBe('#F4F6FB');
    expect(result.current.c.aurora).toBeNull();
    expect(result.current.c.primary).toBe('#2563EB');
  });

  it('uses blue buttons with white text on light pages, and no purple', async () => {
    const { result } = await renderHook(() => useTheme());
    expect(result.current.c.gradient).toEqual(['#1D4ED8', '#2563EB', '#0EA5E9']);
    expect(result.current.c.primaryText).toBe('#FFFFFF');
    const all = JSON.stringify(result.current.c).toUpperCase();
    for (const purple of ['#A78BFA', '#818CF8', '#8B5CF6', '#C084FC', '#6366F1']) expect(all).not.toContain(purple);
  });

  it('uses the same night palette and red LIVE tag in live video screens', async () => {
    const { result } = await renderHook(() => useTheme());
    expect(liveColors.background).toBe('#07090C');
    expect(result.current.c.live).toBe(liveColors.live);
  });

  it('has no pink in any preset', () => {
    for (const preset of ['glass-sky', 'midnight', 'aurora', 'daylight'] as const) {
      const { light, dark } = brandPalettes({ preset });
      const colours = JSON.stringify([light, dark]).toUpperCase();
      for (const pink of PINK) expect(colours).not.toContain(pink);
    }
  });
});

describe('brand', () => {
  it('defaults to Zynalive on the Clean Daylight preset, with videos switched off', () => {
    expect(brand.name).toBe('Zynalive');
    expect(brand.theme.preset).toBe('daylight');
    expect(hasFeature('partyRooms')).toBe(true);
    expect(hasFeature('pkBattles')).toBe(true);
    expect(hasFeature('videos')).toBe(false);
  });

  it('keeps Glass & sky light, with navy live rooms, for other brands', () => {
    const sky = brandPalettes({ preset: 'glass-sky' });
    expect(sky.appearance).toBe('light');
    expect(sky.light.primary).toBe('#0369A1');
    expect(sky.light.aurora).toBeNull();
    expect(sky.dark.background).toBe('#061826');
  });

  it('keeps Midnight available as a dark preset for other brands', () => {
    const night = brandPalettes({ preset: 'midnight' });
    expect(night.appearance).toBe('dark');
    expect(night.light.background).toBe('#0E0E10');
    expect(night.light.primary).toBe('#A78BFA');
  });

  it("swaps in a client's own main colour and keeps the rest of the preset", () => {
    const base = brandPalettes({ preset: 'glass-sky' });
    const custom = brandPalettes({ preset: 'glass-sky', primary: '#E8344E' });
    expect(custom.light.primary).toBe('#E8344E');
    expect(custom.light.gradient[1]).toBe('#E8344E');
    expect(custom.light.sky).toEqual(base.light.sky);
    expect(custom.light.text).toBe(base.light.text);
    expect(custom.dark.background).toBe(base.dark.background);
  });

  it('lightens a client colour on a dark preset so text on it stays readable', () => {
    const custom = brandPalettes({ preset: 'midnight', primary: '#2563EB' });
    expect(custom.light.background).toBe('#0E0E10');
    expect(custom.light.primary).not.toBe('#2563EB');
    expect(custom.light.primaryText).toBe('#140A2E');
  });

  it('ignores an invalid colour', () => {
    expect(brandPalettes({ preset: 'glass-sky', primary: 'red' }).light.primary).toBe('#0369A1');
  });
});

describe('unit names', () => {
  it('calls the bought unit diamonds and the earned unit beans for Zynalive', () => {
    expect(U.Spend).toBe('Diamonds');
    expect(U.earn).toBe('beans');
    expect(units(1)).toBe('1 diamond');
    expect(units(1250)).toBe('1,250 diamonds');
    expect(units(2, 'earn')).toBe('2 beans');
  });
});
