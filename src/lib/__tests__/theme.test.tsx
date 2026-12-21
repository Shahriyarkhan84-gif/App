import { renderHook } from '@testing-library/react-native';
import * as RN from 'react-native';

import { brand, hasFeature, U, units } from '../brand';
import { appIsDark, brandPalettes, liveColors, useTheme } from '../theme';

const PINK = ['#F48FB8', '#D62872', '#FF7AA2', '#C98CF5', '#9B2FE0'];

describe('useTheme', () => {
  it('is the brand look (iOS Liquid Glass): dark purple-blue-teal pages, whatever the phone setting', async () => {
    jest.spyOn(RN, 'useColorScheme').mockReturnValue('light');
    const { result } = await renderHook(() => useTheme());
    expect(result.current.scheme).toBe('dark');
    expect(appIsDark).toBe(true);
    expect(result.current.c.background).toBe('#140B29');
    expect(result.current.c.primary).toBe('#E11D5A');
  });

  it('uses coral buttons with white text and a purple-blue-teal banner gradient', async () => {
    const { result } = await renderHook(() => useTheme());
    expect(result.current.c.gradient).toEqual(['#7C3AED', '#2F7FE4', '#0B6B61']);
    expect(result.current.c.primaryText).toBe('#FFFFFF');
  });

  it('keeps live video screens on the dark palette with the red LIVE tag', async () => {
    const { result } = await renderHook(() => useTheme());
    expect(liveColors.background).not.toBe(result.current.c.background);
    expect(result.current.c.live).toBe(liveColors.live);
  });

  it('keeps Clean Daylight blue with no purple for other brands', () => {
    const day = brandPalettes({ preset: 'daylight' });
    expect(day.light.primary).toBe('#2563EB');
    const all = JSON.stringify(day.light).toUpperCase();
    for (const purple of ['#A78BFA', '#818CF8', '#8B5CF6', '#C084FC', '#6366F1']) expect(all).not.toContain(purple);
  });

  it('has none of the old rejected pinks in any preset', () => {
    for (const preset of ['glass-sky', 'midnight', 'aurora', 'daylight', 'neon', 'sunset', 'ios-glass'] as const) {
      const { light, dark } = brandPalettes({ preset });
      const colours = JSON.stringify([light, dark]).toUpperCase();
      for (const pink of PINK) expect(colours).not.toContain(pink);
    }
  });

  it('keeps iOS Liquid Glass dark enough that white text passes 4.5:1 once a glass card sits on top', () => {
    const { light } = brandPalettes({ preset: 'ios-glass' });
    // A glassFill at 16% white opacity composited over the darkest-reading backdrop stop (teal).
    const blend = (hex: string, opacity: number) => {
      const n = parseInt(hex.slice(1), 16);
      const mix = (v: number) => Math.round(v * (1 - opacity) + 255 * opacity);
      return [mix(n >> 16), mix((n >> 8) & 255), mix(n & 255)] as const;
    };
    const relLuminance = ([r, g, b]: readonly [number, number, number]) => {
      const lin = (v: number) => { const c = v / 255; return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; };
      return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
    };
    const contrast = (l1: number, l2: number) => (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
    const tealStop = light.sky[2];
    const blended = relLuminance(blend(tealStop, 0.16));
    expect(contrast(1, blended)).toBeGreaterThanOrEqual(4.5); // white text
    const whiteL = 1;
    expect(contrast(whiteL, blended)).toBeGreaterThanOrEqual(4.5);
  });
});

describe('brand', () => {
  it('defaults to Zynalive on the iOS Liquid Glass preset, with videos switched off', () => {
    expect(brand.name).toBe('Zynalive');
    expect(brand.theme.preset).toBe('ios-glass');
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
