import { toE164 } from '../phone';

describe('toE164', () => {
  it('joins the country code and drops the local leading 0', () => {
    expect(toE164('+92', '0300 1234567')).toBe('+923001234567');
    expect(toE164('44', '7918 100831')).toBe('+447918100831');
  });
  it('ignores spaces, dashes and brackets', () => {
    expect(toE164('+1', '(415) 555-0100')).toBe('+14155550100');
  });
  it('is empty without a number', () => {
    expect(toE164('+92', '')).toBe('');
  });
});
