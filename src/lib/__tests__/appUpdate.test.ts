import { currentBuild, updateAvailable, updateUrl } from '@/lib/appUpdate';
jest.mock('@/lib/env', () => ({ env: { siteUrl: 'https://zynalive.com/' } }));

describe('app update reminder', () => {
  it('reads the build number', () => {
    expect(currentBuild('16')).toBe(16);
    expect(currentBuild(undefined)).toBeNull();
    expect(currentBuild('abc')).toBeNull();
    expect(currentBuild('0')).toBeNull();
  });
  it('reminds only when the server has a newer build', () => {
    expect(updateAvailable({ latest_build: 17 }, 16)).toBe(true);
    expect(updateAvailable({ latest_build: 16 }, 16)).toBe(false);
    expect(updateAvailable({ latest_build: 15 }, 16)).toBe(false);
    expect(updateAvailable({ latest_build: 17 }, null)).toBe(false);
    expect(updateAvailable(null, 16)).toBe(false);
  });
  it('links to the setting, else the download page', () => {
    expect(updateUrl({ latest_build: 2, url: 'https://x.test/a.apk' })).toBe('https://x.test/a.apk');
    expect(updateUrl({ latest_build: 2 })).toBe('https://zynalive.com/download');
    // A non-https link is never opened; the download page is used instead.
    expect(updateUrl({ latest_build: 2, url: 'javascript:alert(1)' })).toBe('https://zynalive.com/download');
    expect(updateUrl({ latest_build: 2, url: 'http://x.test/a.apk' })).toBe('https://zynalive.com/download');
  });
});
