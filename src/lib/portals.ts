import { Linking, Platform } from 'react-native';

import { brand } from '@/lib/brand';

/**
 * The agency portal and the reseller center live on the website, each on its own address
 * (agency.<site>, reseller.<site>, admin.<site>; vercel.json sends those hosts to /agency, /reseller-center
 * and /admin).
 * The phone app links out to them instead of showing them inside the app.
 */
export type Portal = 'agency' | 'reseller' | 'admin';

function siteHost() {
  try {
    return new URL(brand.website).host.replace(/^www\./, '');
  } catch {
    return 'zynalive.com';
  }
}

export function portalUrl(portal: Portal) {
  return `https://${portal}.${siteHost()}`;
}

/** Portals are shown in the app only on the web build (that's where the portal URLs point). */
export const portalsInApp = Platform.OS === 'web';

export async function openPortal(portal: Portal) {
  await Linking.openURL(portalUrl(portal));
}
