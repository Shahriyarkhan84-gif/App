import { levelProgress, tierOf } from '../levels';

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

describe('tierOf', () => {
  it('puts each level in its group', () => {
    expect(tierOf(1)).toBe(0);
    expect(tierOf(9)).toBe(0);
    expect(tierOf(10)).toBe(1);
    expect(tierOf(50)).toBe(4);
    expect(tierOf(80)).toBe(4);
  });
});
