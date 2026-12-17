import { portalFromHost, subdomainHome } from '../subdomain';

describe('subdomainHome', () => {
  it('opens the creator dashboard and the agency portal on their subdomains', () => {
    expect(subdomainHome('creator.zynalive.com')).toBe('/host/dashboard');
    expect(subdomainHome('Agency.zynalive.com')).toBe('/agency');
    expect(subdomainHome('reseller.zynalive.com')).toBe('/reseller-center');
    expect(subdomainHome('admin.zynalive.com')).toBe('/admin');
    expect(subdomainHome('h1.zynalive.com')).toBe('/owner');
  });

  it('leaves every other host alone', () => {
    expect(subdomainHome('zynalive.com')).toBeNull();
    expect(subdomainHome('www.zynalive.com')).toBeNull();
    expect(subdomainHome('creators.zynalive.com')).toBeNull();
    expect(subdomainHome(undefined)).toBeNull();
  });
});

describe('portalFromHost', () => {
  it('knows the sign-in-only staff portals', () => {
    expect(portalFromHost('admin.zynalive.com')).toBe('admin');
    expect(portalFromHost('Agency.zynalive.com')).toBe('agency');
    expect(portalFromHost('reseller.zynalive.com')).toBe('reseller');
    expect(portalFromHost('h1.zynalive.com')).toBe('owner');
  });

  it('treats the main site and the creator dashboard as normal (sign-up allowed)', () => {
    expect(portalFromHost('zynalive.com')).toBeNull();
    expect(portalFromHost('creator.zynalive.com')).toBeNull();
    expect(portalFromHost(undefined)).toBeNull();
  });
});
