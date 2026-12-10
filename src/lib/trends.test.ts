import { describe, expect, it } from 'vitest';
import { rankTrends, trendQueries, type TrendList } from './trends.js';
import type { Track } from '../engine/types.js';

const NOW = Date.parse('2026-12-09T12:00:00Z');
const DAY = 86_400_000;
const t = (id: string, name: string, artist: string, release = '2026-11-20'): Track => ({
  id, uri: `spotify:track:${id}`, name, artists: [{ id: artist, name: artist }], album: { name: name, releaseDate: release }, addedAt: '', durationMs: 180_000,
});
const iso = (daysAgo: number) => new Date(NOW - daysAgo * DAY).toISOString();

describe('Trend-Scout', () => {
  it('Songs in mehreren Listen und frisch hinzugefügt gewinnen', () => {
    const a = t('a', 'Earrings', 'Malcolm Todd');
    const b = t('b', 'Old Hit', 'Someone', '2019-01-01');
    const c = t('c', 'Nicole Kidman', 'Artist C');
    const lists: TrendList[] = [
      { name: 'l1', items: [{ track: b, addedAt: iso(200) }, { track: a, addedAt: iso(3) }] },
      { name: 'l2', items: [{ track: a, addedAt: iso(5) }, { track: c, addedAt: iso(2) }] },
      { name: 'l3', items: [{ track: { ...a, id: 'a2' }, addedAt: iso(1) }] }, // andere Version, gleicher Song
    ];
    const ranked = rankTrends(lists, 'tiktok', NOW);
    expect(ranked[0].track.name).toBe('Earrings');
    expect(ranked[0].lists).toBe(3);
    expect(ranked[0].why).toBe('In 3 TikTok-Trendlisten');
    expect(ranked.at(-1)!.track.name).toBe('Old Hit');
  });

  it('bei „neu“ zählen frische Veröffentlichungen, alte werden abgewertet', () => {
    const fresh = t('f', 'Fresh', 'X', '2026-12-01');
    const old = t('o', 'Old', 'Y', '2024-03-01');
    const ranked = rankTrends([{ name: 'l', items: [{ track: old, addedAt: iso(1) }, { track: fresh, addedAt: iso(1) }] }], 'new', NOW);
    expect(ranked[0].track.id).toBe('f');
    expect(ranked[0].why).toContain('Neu · 1. Dezember');
  });

  it('Suchbegriffe enthalten Monat und Jahr', () => {
    const q = trendQueries('tiktok', new Date('2026-12-09'));
    expect(q).toContain('tiktok songs December 2026');
    expect(q.some((x) => x.includes('Dezember 2026'))).toBe(true);
  });
});

import { rankSimilar } from './trends.js';
describe('Ähnliches über Playlists', () => {
  it('bevorzugt Songs, die neben mehreren deiner Künstler stehen, ohne die Künstler selbst', () => {
    const own = t('o', 'Rote Flaggen', 'Berq');
    const a = t('a', 'Song A', 'Edwin Rosen');
    const b = t('b', 'Song B', 'Someone');
    const ranked = rankSimilar(
      [
        { name: 'l1', seed: 'Berq', items: [{ track: own, addedAt: '' }, { track: a, addedAt: '' }, { track: b, addedAt: '' }] },
        { name: 'l2', seed: 'Bon Iver', items: [{ track: a, addedAt: '' }] },
      ],
      ['Berq', 'Bon Iver'],
    );
    expect(ranked.map((h) => h.track.id)).toEqual(['a', 'b']);
    expect(ranked[0].lists).toBe(2);
  });
});

import { rankClassics } from './trends.js';
describe('Klassiker', () => {
  it('Künstler-Klassiker: nur Songs des Künstlers, sortiert nach Anzahl Best-of-Listen', () => {
    const k = (id: string, n: string) => t(id, n, 'Kanye West');
    const other = t('x', 'Other', 'Someone');
    const lists = [
      { name: 'a', items: [k('1', 'Heartless'), k('2', 'Power'), other].map((track) => ({ track, addedAt: '' })) },
      { name: 'b', items: [k('1', 'Heartless'), k('2', 'Power')].map((track) => ({ track, addedAt: '' })) },
      { name: 'c', items: [k('1', 'Heartless'), k('3', 'Rare')].map((track) => ({ track, addedAt: '' })) },
    ];
    const r = rankClassics(lists, 'kanye west');
    expect(r.map((h) => h.track.name)).toEqual(['Heartless', 'Power']);
    expect(r[0].lists).toBe(3);
  });
});

import { personalClassics } from './trends.js';
describe('Persönliche Klassiker', () => {
  it('sortiert Welten nach deinen Genres und nimmt Künstler mit mehreren Likes', () => {
    const lib = [t('1', 'A', 'Oasis'), t('2', 'B', 'Oasis'), t('3', 'C', 'Drake'), t('4', 'D', 'Drake'), t('5', 'E', 'Einmal')];
    const dna = {
      '1': { energy: 3, mood: 'happy', genres: ['indie'] },
      '2': { energy: 3, mood: 'happy', genres: ['rock'] },
      '3': { energy: 3, mood: 'hype', genres: ['rap'] },
    } as never;
    const r = personalClassics(lib, dna);
    expect(r.worlds[0]).toBe('britpop');
    expect(r.artists).toEqual(['Oasis', 'Drake']);
  });
});
