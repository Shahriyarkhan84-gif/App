/**
 * creator.zynalive.com opens the creator dashboard, agency.zynalive.com the agency portal,
 * reseller.zynalive.com the reseller center, admin.zynalive.com the admin console and
 * h1.zynalive.com the owner console (above admin; owner, 17 Dec 2026).
 * vercel.json sends "/" on those hosts to the screen; the app uses this when it lands on "/"
 * again after sign-in.
 */
export function subdomainHome(hostname: string | undefined): '/host/dashboard' | '/agency' | '/reseller-center' | '/admin' | '/owner' | null {
  const sub = hostname?.toLowerCase().split('.')[0];
  if (sub === 'creator') return '/host/dashboard';
  if (sub === 'agency') return '/agency';
  if (sub === 'reseller') return '/reseller-center';
  if (sub === 'admin') return '/admin';
  if (sub === 'h1') return '/owner';
  return null;
}

export type PortalHost = 'admin' | 'agency' | 'reseller' | 'owner';

/** admin./agency./reseller./h1.zynalive.com: staff portals, where people only sign in (no new accounts). */
export function portalFromHost(hostname: string | undefined): PortalHost | null {
  const sub = hostname?.toLowerCase().split('.')[0];
  if (sub === 'admin' || sub === 'agency' || sub === 'reseller') return sub;
  if (sub === 'h1') return 'owner';
  return null;
}
