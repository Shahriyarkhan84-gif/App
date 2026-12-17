import { Linking, Platform } from 'react-native';

import { brand } from '@/lib/brand';

/**
 * The agency portal, reseller center, admin console and owner console live on the website, each on
 * its own address (agency.<site>, reseller.<site>, admin.<site>, h1.<site>; vercel.json sends those
 * hosts to /agency, /reseller-center, /admin and /owner).
 * The phone app links out to them instead of showing them inside the app.
 */
export type Portal = 'agency' | 'reseller' | 'admin' | 'owner';

function siteHost() {
  try {
    return new URL(brand.website).host.replace(/^www\./, '');
  } catch {
    return 'zynalive.com';
  }
}

/** Every portal is "<name>.<site>" except the owner console, which is h1.<site> (owner, 17 Dec 2026). */
export function portalUrl(portal: Portal) {
  return `https://${portal === 'owner' ? 'h1' : portal}.${siteHost()}`;
}

/** Portals are shown in the app only on the web build (that's where the portal URLs point). */
export const portalsInApp = Platform.OS === 'web';

export async function openPortal(portal: Portal) {
  await Linking.openURL(portalUrl(portal));
}
