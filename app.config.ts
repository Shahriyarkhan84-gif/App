/// <reference types="node" />
import fs from 'node:fs';
import path from 'node:path';

import type { ConfigContext, ExpoConfig } from 'expo/config';

import type { Brand } from './src/lib/brand.types';

/**
 * White-label build config. app.json holds everything shared by every client's app; this file
 * swaps in one brand from `brands/<id>/brand.json` (name, ids, icons, permission wording) and
 * hands the brand to the app as `extra.brand`. Pick the brand with BRAND=<id> (default: zynalive),
 * e.g. `BRAND=acme npx eas-cli build --profile production`.
 */
export default ({ config }: ConfigContext): ExpoConfig => {
  const id = process.env.BRAND || 'zynalive';
  const file = path.join(__dirname, 'brands', id, 'brand.json');
  if (!fs.existsSync(file)) throw new Error(`Unknown BRAND "${id}": ${file} not found`);
  const brand = JSON.parse(fs.readFileSync(file, 'utf8')) as Brand;
  const a = brand.assets;
  // Permission prompts and other native strings in app.json say "Zynalive"; use the brand's name.
  const rename = <T,>(value: T): T => JSON.parse(JSON.stringify(value).replace(/Zynalive/g, brand.name.replace(/["\\]/g, '')));

  // Dark presets get a dark splash, root background and native controls.
  const darkBackdrops: Partial<Record<Brand['theme']['preset'], string>> = { midnight: '#0E0E10', aurora: '#070B14', neon: '#0B0A1F' };
  const dark = brand.theme.preset in darkBackdrops;
  const backdrop = darkBackdrops[brand.theme.preset] ?? config.backgroundColor ?? '#FFFFFF';

  const plugins = rename(config.plugins ?? []).map((p): string | [string, unknown] =>
    Array.isArray(p) && p[0] === 'expo-splash-screen'
      ? [p[0], { ...(p[1] as object), image: a.splash, ...(dark ? { backgroundColor: backdrop } : {}) }]
      : (p as string | [string, unknown]),
  );

  return {
    ...config,
    name: brand.name,
    slug: brand.app.slug,
    scheme: brand.app.scheme,
    icon: a.icon,
    userInterfaceStyle: dark ? 'dark' : config.userInterfaceStyle,
    backgroundColor: backdrop,
    owner: brand.app.easOwner,
    ios: { ...rename(config.ios), bundleIdentifier: brand.app.iosBundleId },
    android: {
      ...config.android,
      package: brand.app.androidPackage,
      adaptiveIcon: { ...config.android?.adaptiveIcon, foregroundImage: a.androidForeground, backgroundImage: a.androidBackground, monochromeImage: a.androidMonochrome },
    },
    web: { ...config.web, favicon: a.favicon },
    plugins,
    updates: { ...config.updates, url: `https://u.expo.dev/${brand.app.easProjectId}` },
    extra: { ...config.extra, brand, eas: { projectId: brand.app.easProjectId } },
  };
};
