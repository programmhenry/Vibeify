// Trend-Scout: holt aktuelle TikTok-Trends und Neuerscheinungen aus öffentlichen, von Nutzern
// gepflegten Spotify-Playlists (z. B. „TikTok Songs Dezember 2026“, „Deutschland Viral 50“).
// Ein Song, der in mehreren solcher Listen steht und dort gerade erst dazukam, ist ein echter Trend.
// Läuft im Browser und in der Server-Automatik (deshalb Importe mit .js).
import * as spotify from './spotify.js';
import type { Track } from '../engine/types.js';

export type TrendKind = 'tiktok' | 'new';

const MONTHS_DE = ['Januar', 'Februar', 'März', 'April', 'Mai', 'Juni', 'Juli', 'August', 'September', 'Oktober', 'November', 'Dezember'];
const MONTHS_EN = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

export function trendQueries(kind: TrendKind, now = new Date()): string[] {
  const y = now.getFullYear();
  const de = MONTHS_DE[now.getMonth()];
  const en = MONTHS_EN[now.getMonth()];
  return kind === 'tiktok'
    ? [`tiktok songs ${en} ${y}`, `tiktok trends ${de} ${y}`, `virale tiktok songs ${y}`, `tiktok viral ${y}`, `tiktok edits ${y}`, `sped up tiktok ${y}`]
    : ['new music friday deutschland', `neuerscheinungen ${de} ${y}`, 'deutschrap neuerscheinungen', `new releases ${en} ${y}`, 'deutschland viral 50', `release radar ${y}`];
}

export interface TrendList {
  name: string;
  items: { track: Track; addedAt: string }[];
}

export interface TrendHit {
  track: Track;
  score: number;
  lists: number;
  why: string;
}

const key = (t: Track) => `${t.name.toLowerCase().replace(/\s*[-(].*$/, '').trim()}|${(t.artists[0]?.name ?? '').toLowerCase()}`;

/** Bewertet Songs über mehrere Trend-Listen: Anzahl Listen, frisch hinzugefügt, (bei „neu“) frisch erschienen. */
export function rankTrends(lists: TrendList[], kind: TrendKind, now = Date.now()): TrendHit[] {
  const DAY = 86_400_000;
  const byKey = new Map<string, { track: Track; score: number; lists: Set<string> }>();
  for (const list of lists) {
    list.items.forEach(({ track, addedAt }, pos) => {
      const k = key(track);
      const e = byKey.get(k) ?? { track, score: 0, lists: new Set<string>() };
      if (e.lists.has(list.name)) return;
      e.lists.add(list.name);
      const added = Date.parse(addedAt);
      const addedDays = Number.isFinite(added) ? (now - added) / DAY : 999;
      const released = Date.parse(track.album.releaseDate ?? '');
      const releaseDays = Number.isFinite(released) ? (now - released) / DAY : 9999;
      let s = 1;
      if (addedDays <= 14) s += 0.6;
      else if (addedDays <= 45) s += 0.3;
      s += Math.max(0, 0.4 - pos / 250); // weiter oben in der Liste = etwas wichtiger
      if (kind === 'new') s += releaseDays <= 30 ? 1.2 : releaseDays <= 90 ? 0.6 : releaseDays > 365 ? -0.8 : 0;
      e.score += s;
      byKey.set(k, e);
    });
  }
  return [...byKey.values()]
    .map((e) => ({
      track: e.track,
      score: e.score,
      lists: e.lists.size,
      why:
        kind === 'tiktok'
          ? e.lists.size >= 2
            ? `In ${e.lists.size} TikTok-Trendlisten`
            : 'Gerade in TikTok-Trendlisten'
          : `Neu${e.track.album.releaseDate ? ` · ${new Date(e.track.album.releaseDate).toLocaleDateString('de-DE', { day: 'numeric', month: 'long' })}` : ''}${e.lists.size >= 2 ? ` · in ${e.lists.size} Release-Listen` : ''}`,
    }))
    .sort((a, b) => b.score - a.score);
}

const looksOld = (name: string, year: number) => {
  const years = [...name.matchAll(/20\d\d/g)].map((m) => Number(m[0]));
  return years.length > 0 && !years.includes(year);
};

/** Sucht passende Trend-Playlists, liest deren erste Seite und bewertet die Songs. */
export async function scoutTrends(
  kind: TrendKind,
  opts: { now?: Date; maxLists?: number; onList?: (done: number, total: number) => void } = {},
): Promise<TrendHit[]> {
  return scoutPlaylists(trendQueries(kind, opts.now ?? new Date()), kind, opts);
}

/** Wie scoutTrends, aber mit eigenen Suchbegriffen (z. B. „gym motivation 2026“ für die feste Gym-Playlist). */
export async function scoutPlaylists(
  queries: string[],
  kind: TrendKind,
  opts: { now?: Date; maxLists?: number; onList?: (done: number, total: number) => void } = {},
): Promise<TrendHit[]> {
  const now = opts.now ?? new Date();
  const found = await Promise.all(queries.map((q) => spotify.searchPlaylists(q, 6).catch(() => [] as spotify.PublicPlaylist[])));
  // Pro Suche die zwei besten Listen: genug Songs, nicht aus einem anderen Jahr.
  const seen = new Set<string>();
  const picked: spotify.PublicPlaylist[] = [];
  for (const results of found) {
    let taken = 0;
    for (const p of results) {
      if (taken >= 2 || seen.has(p.id) || p.ownerId === 'spotify' || p.total < 20 || looksOld(p.name, now.getFullYear())) continue;
      seen.add(p.id);
      picked.push(p);
      taken++;
    }
  }
  const lists = picked.slice(0, opts.maxLists ?? 10);
  const read: TrendList[] = [];
  let done = 0;
  await Promise.all(
    lists.map(async (p) => {
      const items = await spotify.playlistHead(p.id, 100).catch(() => []);
      if (items.length) read.push({ name: p.id, items });
      opts.onList?.(++done, lists.length);
    }),
  );
  return rankTrends(read, kind, now.getTime());
}

export interface SimilarHit {
  track: Track;
  score: number;
  lists: number;
  seed: string;
}

/**
 * „Leute, die X hören, hören auch …“: Songs, die in mehreren öffentlichen Playlists
 * neben deinen Künstlern stehen. Songs der Ausgangs-Künstler selbst zählen nicht.
 */
export function rankSimilar(lists: (TrendList & { seed: string })[], seeds: string[], known = new Set<string>()): SimilarHit[] {
  const seedSet = new Set(seeds.map((s) => s.toLowerCase()));
  const byKey = new Map<string, { track: Track; score: number; lists: Set<string>; seeds: Map<string, number> }>();
  for (const list of lists) {
    list.items.forEach(({ track }, pos) => {
      if (track.artists.some((a) => seedSet.has(a.name.toLowerCase()))) return;
      const k = key(track);
      const e = byKey.get(k) ?? { track, score: 0, lists: new Set<string>(), seeds: new Map<string, number>() };
      if (e.lists.has(list.name)) return;
      e.lists.add(list.name);
      e.seeds.set(list.seed, (e.seeds.get(list.seed) ?? 0) + 1);
      e.score += 1 + Math.max(0, 0.3 - pos / 300);
      byKey.set(k, e);
    });
  }
  return [...byKey.values()]
    .map((e) => {
      const fresh = !e.track.artists.some((a) => known.has(a.name.toLowerCase()));
      // Mehrere verschiedene Ausgangs-Künstler = passt wirklich zu deinem Geschmack, nicht nur zu einem.
      const score = e.score + (e.seeds.size - 1) * 0.8 + (fresh ? 0.6 : 0);
      const seed = [...e.seeds].sort((a, b) => b[1] - a[1])[0][0];
      return { track: e.track, score, lists: e.lists.size, seed };
    })
    .sort((a, b) => b.score - a.score);
}

/** Sucht Playlists rund um die Ausgangs-Künstler und bewertet, was dort gemeinsam auftaucht. */
export async function scoutSimilar(
  seeds: string[],
  opts: { known?: Set<string>; maxLists?: number; onList?: (done: number, total: number) => void } = {},
): Promise<SimilarHit[]> {
  const pickSeeds = seeds.slice(0, 8);
  // Nur der Künstlername liefert oft „Alle Songs von X“ – das bringt nichts Neues. Deshalb gemischte Suchen:
  // „songs like X“, „X vibes“ und Paare deiner Künstler (Playlists, in denen beide stehen).
  const queries: { q: string; seed: string }[] = [];
  pickSeeds.forEach((s, i) => {
    queries.push({ q: `songs like ${s}`, seed: s }, { q: `${s} vibes`, seed: s });
    const other = pickSeeds[(i + 1) % pickSeeds.length];
    if (other && other !== s) queries.push({ q: `${s} ${other}`, seed: s });
  });
  const found = await Promise.all(queries.map(({ q }) => spotify.searchPlaylists(q, 5).catch(() => [] as spotify.PublicPlaylist[])));
  const seen = new Set<string>();
  const picked: (spotify.PublicPlaylist & { seed: string })[] = [];
  const onlyArtist = (name: string) => /\b(this is|complete|best of|discography|alle songs|all songs)\b/i.test(name);
  found.forEach((results, i) => {
    let taken = 0;
    for (const p of results) {
      if (taken >= 2 || seen.has(p.id) || p.ownerId === 'spotify' || p.total < 15 || onlyArtist(p.name)) continue;
      seen.add(p.id);
      picked.push({ ...p, seed: queries[i].seed });
      taken++;
    }
  });
  // Gleichmäßig über die Ausgangs-Künstler verteilen, statt die ersten Suchen zu bevorzugen.
  const lists = picked.sort(() => Math.random() - 0.5).slice(0, opts.maxLists ?? 24);
  const read: (TrendList & { seed: string })[] = [];
  let done = 0;
  await Promise.all(
    lists.map(async (p) => {
      const items = await spotify.playlistHead(p.id, 100).catch(() => []);
      if (items.length) read.push({ name: p.id, seed: p.seed, items });
      opts.onList?.(++done, lists.length);
    }),
  );
  return rankSimilar(read, pickSeeds, opts.known);
}
