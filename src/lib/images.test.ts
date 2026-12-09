import { describe, expect, it } from 'vitest';
import { vibeQuery, wrapCoverTitle } from './images';

describe('vibeQuery', () => {
  it.each([
    ['GYM Beats', 'gym dark moody'],
    ['Cruising', 'night drive road'],
    ['Night Drive', 'night drive road'],
    ['Winter 2026', 'winter night lights'],
    ['Dezember', 'winter night lights'],
    ['Sad Songs', 'rain window moody'],
    ['Herzklopfen', 'rain window moody'],
    ['  Sonntag  ', 'Sonntag aesthetic'],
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
