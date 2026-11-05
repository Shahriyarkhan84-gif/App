import { passwordChecks } from '../passwordRules';

describe('passwordChecks', () => {
  const ok = (a: string, b: string) => passwordChecks(a, b).map((r) => r.ok);
  it('flags short, letters-only and mismatched passwords', () => {
    expect(ok('abc1', 'abc1')).toEqual([false, true, true]);
    expect(ok('abcdefgh', 'abcdefgh')).toEqual([true, false, true]);
    expect(ok('abcdefg1', 'abcdefg2')).toEqual([true, true, false]);
  });
  it('passes a good password typed twice', () => {
    expect(ok('Zyna2026live', 'Zyna2026live')).toEqual([true, true, true]);
  });
  it('empty fields do not count as matching', () => {
    expect(ok('', '')[2]).toBe(false);
  });
});
