import { levelProgress } from '../levels';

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
