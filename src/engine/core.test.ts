import { describe, expect, it } from 'vitest';
import { composeCore, coreDue } from './core.js';
import { seeded } from './random.js';
import type { Track } from './types.js';

const t = (id: string, name = `Song ${id}`, artist = `A${id}`): Track => ({ id, uri: `spotify:track:${id}`, name, artists: [{ id: artist, name: artist }], album: { name: '' }, addedAt: '', durationMs: 180_000 });
const many = (prefix: string, n: number) => Array.from({ length: n }, (_, i) => t(`${prefix}${i}`));

describe('Feste Playlists', () => {
  it('neu anlegen mischt Likes, alte Playlists und Trends ohne doppelte Fassungen', () => {
    const lib = many('l', 40);
    const legacy = [...many('g', 20), t('dup', 'Song l0 (Sped Up)', 'Al0')];
    const { tracks } = composeCore({ length: 40, library: lib, legacy, trends: many('t', 20), rng: seeded(1) });
    expect(tracks).toHaveLength(40);
    expect(tracks.filter((x) => x.id.startsWith('l')).length).toBe(20);
    expect(tracks.filter((x) => x.id.startsWith('g')).length + tracks.filter((x) => x.id === 'dup').length).toBe(10);
    expect(tracks.filter((x) => x.id.startsWith('t')).length).toBe(10);
    expect(new Set(tracks.map((x) => x.id)).size).toBe(40);
  });

  it('auffrischen: Eigenes und Flammen bleiben, ein Teil wird ersetzt, Weg-Songs fliegen', () => {
    const ours = many('o', 20);
    const mine = t('me');
    const { tracks, written } = composeCore({
      length: 20,
      library: many('l', 30),
      legacy: [],
      trends: many('t', 10),
      current: [mine, ...ours],
      written: ours.map((x) => x.uri),
      bangers: { o5: 1 },
      nope: { o6: 1 },
      keepShare: 0.5,
      rng: seeded(2),
    });
    expect(tracks[0].id).toBe('me');
    expect(written).not.toContain(mine.uri);
    expect(tracks.map((x) => x.id)).toContain('o5');
    expect(tracks.map((x) => x.id)).not.toContain('o6');
    expect(tracks.filter((x) => x.id.startsWith('o')).length).toBe(10);
    expect(tracks).toHaveLength(20);
  });

  it('wöchentlich fällig', () => {
    expect(coreDue(undefined, '2026-12-09')).toBe(true);
    expect(coreDue('2026-12-03', '2026-12-09')).toBe(false);
    expect(coreDue('2026-12-02', '2026-12-09')).toBe(true);
  });
});
