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
  const now = opts.now ?? new Date();
  const found = await Promise.all(trendQueries(kind, now).map((q) => spotify.searchPlaylists(q, 6).catch(() => [] as spotify.PublicPlaylist[])));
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
