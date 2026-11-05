import { Platform } from 'react-native';

import { portalFromHost, type PortalHost } from './subdomain';

/** Which staff portal this web page is (admin / agency / reseller subdomain); null in the app and on zynalive.com. */
export function usePortalHost(): PortalHost | null {
  if (Platform.OS !== 'web') return null;
  return portalFromHost(globalThis.location?.hostname);
}
