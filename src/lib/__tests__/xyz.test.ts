import { cardFace, handLetter, pickShares, revealedCount, REVEAL_STEP_MS, secondsUntil } from '../xyz';

describe('xyz helpers', () => {
  it('reads server card numbers', () => {
    expect(cardFace(0)).toEqual({ rank: '2', suit: '♠', red: false });
    expect(cardFace(51)).toEqual({ rank: 'A', suit: '♦', red: true });
    expect(cardFace(45)).toEqual({ rank: 'K', suit: '♥', red: true });
  });

  it('turns cards over one at a time after picks close', () => {
    const close = '2026-11-05T10:00:30.000Z';
    const t = new Date(close).getTime();
    expect(revealedCount(close, t - 1)).toBe(0);
    expect(revealedCount(close, t)).toBe(1);
    expect(revealedCount(close, t + REVEAL_STEP_MS * 4)).toBe(5);
    expect(revealedCount(close, t + 60_000)).toBe(9);
  });

  it('counts down whole seconds', () => {
    expect(secondsUntil('2026-11-05T10:00:30.000Z', new Date('2026-11-05T10:00:11.500Z').getTime())).toBe(19);
    expect(secondsUntil('2026-11-05T10:00:30.000Z', new Date('2026-11-05T10:01:00.000Z').getTime())).toBe(0);
  });

  it('shares picks as percentages', () => {
    expect(pickShares({ X: 0, Y: 0, Z: 0 })).toEqual({ X: 0, Y: 0, Z: 0 });
    expect(pickShares({ X: 1, Y: 2, Z: 1 })).toEqual({ X: 25, Y: 50, Z: 25 });
  });

  it('letters for the history board', () => {
    expect(['High card', 'Pair', 'Sequence', 'Trail'].map(handLetter)).toEqual(['H', 'P', 'S', 'T']);
  });
});
