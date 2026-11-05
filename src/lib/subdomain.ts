/**
 * creator.zynalive.com opens the creator dashboard, agency.zynalive.com the agency portal and
 * reseller.zynalive.com the reseller center and admin.zynalive.com the owner admin console.
 * vercel.json sends "/" on those hosts to the screen; the app uses this when it lands on "/"
 * again after sign-in.
 */
export function subdomainHome(hostname: string | undefined): '/host/dashboard' | '/agency' | '/reseller-center' | '/admin' | null {
  const sub = hostname?.toLowerCase().split('.')[0];
  if (sub === 'creator') return '/host/dashboard';
  if (sub === 'agency') return '/agency';
  if (sub === 'reseller') return '/reseller-center';
  if (sub === 'admin') return '/admin';
  return null;
}

export type PortalHost = 'admin' | 'agency' | 'reseller';

/** admin./agency./reseller.zynalive.com: staff portals, where people only sign in (no new accounts). */
export function portalFromHost(hostname: string | undefined): PortalHost | null {
  const sub = hostname?.toLowerCase().split('.')[0];
  return sub === 'admin' || sub === 'agency' || sub === 'reseller' ? sub : null;
}

export const PORTAL_TITLES: Record<PortalHost, { title: string; subtitle: string }> = {
  admin: { title: 'Admin console', subtitle: 'Sign in with your owner or staff account.' },
  agency: { title: 'Agency portal', subtitle: 'Sign in with your agency owner or manager account.' },
  reseller: { title: 'Reseller center', subtitle: 'Sign in with your reseller account.' },
};
