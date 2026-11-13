import { levelProgress, levelRanges, rangeOf } from '../levels';

describe('levelProgress', () => {
  it('measures progress inside a level and what is left', () => {
    expect(levelProgress({ level: 3, amount: 531, current: 283, next: 779, max: 50 })).toEqual({ pct: 0.5, toGo: 248 });
  });
  it('starts at zero', () => {
    expect(levelProgress({ level: 1, amount: 0, current: 0, next: 50, max: 50 })).toEqual({ pct: 0, toGo: 50 });
  });
  it('is full at the top level', () => {
    expect(levelProgress({ level: 50, amount: 9e6, current: 840350, next: null, max: 50 })).toEqual({ pct: 1, toGo: null });
  });
});

describe('levelRanges', () => {
  it('splits levels into groups of ten', () => {
    expect(levelRanges(50).map((r) => `${r.from}-${r.to}`)).toEqual(['1-10', '11-20', '21-30', '31-40', '41-50']);
    expect(levelRanges(25).at(-1)).toEqual({ from: 21, to: 25 });
  });
  it('finds the group of a level', () => {
    expect(rangeOf(1)).toBe(0);
    expect(rangeOf(10)).toBe(0);
    expect(rangeOf(11)).toBe(1);
  });
});
