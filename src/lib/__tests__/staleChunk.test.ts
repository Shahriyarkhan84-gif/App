import { freshUrl, isStaleChunkError } from '../staleChunk';

describe('isStaleChunkError', () => {
  it('spots Safari, Chrome, Firefox and webpack wording', () => {
    expect(isStaleChunkError(new Error('Loading module https://zynalive.com/_expo/static/js/web/settings-249f.js failed. (error: x)'))).toBe(true);
    expect(isStaleChunkError(new TypeError('Failed to fetch dynamically imported module: https://x/a.js'))).toBe(true);
    expect(isStaleChunkError(new TypeError('Importing a module script failed.'))).toBe(true);
    expect(isStaleChunkError(new TypeError('error loading dynamically imported module'))).toBe(true);
    const e = new Error('Loading chunk 42 failed.'); e.name = 'ChunkLoadError';
    expect(isStaleChunkError(e)).toBe(true);
  });
  it('ignores ordinary errors', () => {
    expect(isStaleChunkError(new Error('Network request failed'))).toBe(false);
    expect(isStaleChunkError(new Error("Cannot read properties of undefined (reading 'id')"))).toBe(false);
    expect(isStaleChunkError(undefined)).toBe(false);
  });
});

describe('freshUrl', () => {
  it('adds or replaces the _v marker and keeps the rest of the address', () => {
    expect(freshUrl('https://zynalive.com/live/abc', 5)).toBe('https://zynalive.com/live/abc?_v=5');
    expect(freshUrl('https://zynalive.com/live/abc?tab=x&_v=1#c', 7)).toBe('https://zynalive.com/live/abc?tab=x&_v=7#c');
  });
});
