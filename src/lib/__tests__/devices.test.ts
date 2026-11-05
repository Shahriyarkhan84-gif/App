import { deviceDetail, deviceName } from '../devices';

describe('deviceName', () => {
  it('names browsers with their system', () => {
    expect(deviceName({ browserName: 'Chrome', deviceType: 'Windows' })).toBe('Chrome on Windows');
  });
  it('names the app by its phone', () => {
    expect(deviceName({ browserName: 'okhttp', deviceType: 'Android', isMobile: true })).toBe('Android phone');
    expect(deviceName({ deviceType: 'iPhone', isMobile: true })).toBe('iPhone');
    expect(deviceName({ isMobile: true })).toBe('Phone');
  });
  it('copes with nothing known', () => {
    expect(deviceName(undefined)).toBe('Unknown device');
    expect(deviceName({})).toBe('Unknown device');
  });
});

describe('deviceDetail', () => {
  const now = Date.parse('2026-11-05T12:00:00Z');
  it('marks this device and adds the place', () => {
    expect(deviceDetail({ city: 'Karachi' }, new Date(now), true, now)).toBe('This device · Karachi');
  });
  it('says how long ago others were used', () => {
    expect(deviceDetail({}, new Date(now - 30 * 60000), false, now)).toBe('Active 30 min ago');
    expect(deviceDetail({ city: 'Lahore', country: 'PK' }, new Date(now - 2 * 3600000), false, now)).toBe('Active 2 h ago · Lahore, PK');
    expect(deviceDetail({}, new Date(now - 3 * 86400000), false, now)).toBe('Active 3 d ago');
  });
});
