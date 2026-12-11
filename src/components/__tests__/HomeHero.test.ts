import { nextSlide, SLIDE_MS } from '../HomeHero';

describe('Home event banner', () => {
  it('moves to the next slide and wraps to the first', () => {
    expect(nextSlide(0, 3)).toBe(1);
    expect(nextSlide(2, 3)).toBe(0);
    expect(nextSlide(0, 0)).toBe(0);
  });
  it('gives each slide a few seconds', () => {
    expect(SLIDE_MS).toBeGreaterThanOrEqual(3000);
  });
});
