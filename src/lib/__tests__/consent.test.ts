// AsyncStorage is mocked in jest.setup.tsx.
import { analyticsAllowed, ANALYTICS_DEFAULT_ON, readConsent, setConsent } from '../consent';

describe('analytics consent', () => {
  it('follows an explicit choice', () => {
    expect(analyticsAllowed('granted')).toBe(true);
    expect(analyticsAllowed('denied')).toBe(false);
  });

  it('uses the platform default before anyone chooses', () => {
    expect(analyticsAllowed(null)).toBe(ANALYTICS_DEFAULT_ON);
  });

  it('remembers the choice', async () => {
    expect(await readConsent()).toBeNull();
    await setConsent('denied');
    expect(await readConsent()).toBe('denied');
    await setConsent('granted');
    expect(await readConsent()).toBe('granted');
  });
});
