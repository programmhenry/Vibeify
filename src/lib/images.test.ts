import { describe, expect, it } from 'vitest';
import { cropRect, PHOTO_FILTERS, vibeQuery, wrapCoverTitle } from './images';

describe('vibeQuery', () => {
  it.each([
    ['GYM Beats', 'gym dark'],
    ['Cruising', 'night drive'],
    ['Night Drive', 'night drive'],
    ['Winter 2026', 'winter lights'],
    ['Dezember', 'winter lights'],
    ['Sad Songs', 'rain window'],
    ['Herzklopfen', 'rain window'],
    ['  Sonntag  ', 'Sonntag'],
    ['   ', 'aesthetic'],
  ])('prefills a search for %s', (name, query) => {
    expect(vibeQuery(name)).toBe(query);
  });
});

describe('wrapCoverTitle', () => {
  const measure = (text: string) => text.length;

  it('wraps on word boundaries and removes extra whitespace and soft hyphens', () => {
    expect(wrapCoverTitle('  Nacht\u00ads   auf der Straße ', 8, measure)).toEqual(['Nachts', 'auf der', 'Straße']);
  });

  it('preserves long words for the canvas sizing pass', () => {
    expect(wrapCoverTitle('Nachtschwärmer Club', 8, measure)).toEqual(['Nachtschwärmer', 'Club']);
  });

  it('returns no lines for an empty title', () => {
    expect(wrapCoverTitle(' \u00ad ', 8, measure)).toEqual([]);
  });
});

describe('cropRect', () => {
  it('centers a square crop at zoom 1', () => {
    expect(cropRect(1000, 500, 1, 0.5, 0.5)).toEqual({ sx: 250, sy: 0, size: 500 });
  });
  it('zooms and clamps focus and zoom', () => {
    expect(cropRect(1000, 500, 2, 0, 1)).toEqual({ sx: 0, sy: 250, size: 250 });
    expect(cropRect(1000, 500, 9, 5, -3)).toEqual({ sx: 750, sy: 0, size: 250 });
    expect(cropRect(400, 400, 0.2, NaN, 0.5).size).toBe(400);
  });
});

describe('PHOTO_FILTERS', () => {
  it('has unique values and starts with original', () => {
    expect(PHOTO_FILTERS[0].value).toBe('original');
    expect(new Set(PHOTO_FILTERS.map((f) => f.value)).size).toBe(PHOTO_FILTERS.length);
  });
});
