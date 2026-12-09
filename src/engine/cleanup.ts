import type { Genre, SongDna, Track } from './types.js';
import { topGenres } from './auto.js';

const VERSION_WORDS = /\b(remaster(ed)?|\d{4} remaster|version|edit|radio|mono|stereo|deluxe|explicit|clean|single|album|bonus)\b/i;
// Eigenständige Fassungen: nie als Duplikat zusammenführen.
const DISTINCT = /\b(live|acoustic|akustik|unplugged|instrumental|sped|slowed|nightcore|remix|mix|demo|vip|taylor|karaoke|orchestral|piano|cover|rework|bootleg|flip)\b/i;
const strip = (m: string) => (VERSION_WORDS.test(m) && !DISTINCT.test(m) ? '' : m);

/** Titel ohne Zusätze wie „(feat. …)“, „- 2011 Remaster“, „(Radio Edit)“. */
export function normalizeTitle(name: string): string {
  let s = name.toLowerCase();
  s = s.replace(/\s*[([](feat\.?|ft\.?|with|prod\.?)[^)\]]*[)\]]/g, '');
  s = s.replace(/\s*[([][^)\]]*[)\]]/g, strip);
  s = s.replace(/\s+-\s+.*$/g, strip);
  return s.replace(/[^\p{L}\p{N} ]/gu, ' ').replace(/\s+/g, ' ').trim();
}

/** Grober Song-Schlüssel: jede Fassung (Remix, Sped Up, Edit, feat.) zählt als derselbe Song. */
export function songKey(t: Pick<Track, 'name' | 'artists'>): string {
  const title = t.name
    .toLowerCase()
    .replace(/\s*[([][^)\]]*[)\]]/g, '')
    .replace(/\s+-\s+.*$/g, '')
    .replace(/[^\p{L}\p{N} ]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return `${title || t.name.toLowerCase()}|${(t.artists[0]?.name ?? '').toLowerCase()}`;
}

// Sampler und Saison-Alben („Winterhits“, „Wintergefühle 2024“, „Best of …“): nicht die normale Version.
const SAMPLER = /\b(hits?|charts?|gef(ü|ue)hle|winter|sommer|summer|christmas|xmas|weihnacht\w*|party|best of|greatest|collection|compilation|sampler|bravo|kuschel\w*|playlist|mixtape vol|top \d+|\d{4} (hits|songs))\b/i;
const ODD_VERSION = /\b(radio|edit|clean|version|remaster(ed)?|single|mono|re-?recorded|sped|slowed|live|acoustic|remix)\b/i;

/** Wie „normal“ eine Fassung ist: Originalalbum/Single des Künstlers, explizit, ohne Zusätze. Höher = besser. */
export function versionScore(t: Track): number {
  let s = 0;
  if (t.isPlayable === false) s -= 100;
  if (t.explicit) s += 20; // explizit vor zensiert, immer
  const albumArtist = t.album.artist?.toLowerCase();
  const ownAlbum = !!albumArtist && t.artists.some((a) => a.name.toLowerCase() === albumArtist);
  if (t.album.type === 'compilation') s -= 12;
  if (SAMPLER.test(t.album.name)) s -= ownAlbum ? 3 : 10; // eigenes Album „Winter“ ist okay, „Winterhits“ nicht
  if (albumArtist && /various|verschiedene|diverse/.test(albumArtist)) s -= 10;
  else if (ownAlbum) s += 4;
  const extra = t.name.match(/[([][^)\]]*[)\]]|\s-\s.*$/g)?.join(' ') ?? '';
  if (ODD_VERSION.test(extra)) s -= 3;
  return s;
}

/** Die Version, die bleiben soll: beste Fassung, bei Gleichstand die zuletzt gelikte. */
export function bestVersion(tracks: Track[]): Track {
  return [...tracks].sort((a, b) => versionScore(b) - versionScore(a) || Date.parse(b.addedAt) - Date.parse(a.addedAt))[0];
}

export interface DuplicateGroup {
  key: string;
  tracks: Track[];
  keep: Track; // Vorschlag nach Regel: normale Version, explizit vor clean
}

export function findDuplicates(library: Track[]): DuplicateGroup[] {
  const byTitle = new Map<string, Track[]>();
  for (const t of library) {
    const title = normalizeTitle(t.name);
    if (!title) continue; // z. B. reine Emoji-Titel: lieber nichts vorschlagen
    const key = `${title}|${(t.artists[0]?.name ?? '').toLowerCase()}`;
    byTitle.set(key, [...(byTitle.get(key) ?? []), t]);
  }
  const out: DuplicateGroup[] = [];
  for (const [key, ts] of byTitle) {
    if (ts.length < 2) continue;
    // Nur Versionen mit (fast) gleicher Länge sind echte Duplikate; gleichnamige Songs („Intro“) bleiben getrennt.
    const byLength = [...ts].sort((a, b) => a.durationMs - b.durationMs);
    let cluster: Track[] = [];
    const flush = () => {
      if (cluster.length > 1) {
        const sorted = [...cluster].sort((a, b) => Date.parse(b.addedAt) - Date.parse(a.addedAt));
        out.push({ key: `${key}|${Math.round(sorted[0].durationMs / 1000)}`, tracks: sorted, keep: bestVersion(sorted) });
      }
      cluster = [];
    };
    for (const t of byLength) {
      if (cluster.length && t.durationMs - cluster[cluster.length - 1].durationMs > 3000) flush();
      cluster.push(t);
    }
    flush();
  }
  return out;
}

export function findUnavailable(library: Track[]): Track[] {
  return library.filter((t) => t.isPlayable === false);
}

export interface TimeCapsule {
  id: string;
  label: string; // „Sommer 23“, „Winter 23/24“
  from: string;
  to: string;
  tracks: Track[];
  vibe?: Genre;
}

/** Sommer = April–September, Winter = Oktober–März. */
export function timeCapsules(library: Track[], dna: Record<string, SongDna>, minSize = 15): TimeCapsule[] {
  const map = new Map<string, TimeCapsule>();
  for (const t of library) {
    const d = new Date(t.addedAt);
    const m = d.getUTCMonth();
    const y = d.getUTCFullYear();
    let id: string, label: string, from: Date, to: Date;
    if (m >= 3 && m <= 8) {
      id = `s${y}`;
      label = `Sommer ${String(y).slice(2)}`;
      from = new Date(Date.UTC(y, 3, 1));
      to = new Date(Date.UTC(y, 9, 1));
    } else {
      const start = m >= 9 ? y : y - 1;
      id = `w${start}`;
      label = `Winter ${String(start).slice(2)}/${String(start + 1).slice(2)}`;
      from = new Date(Date.UTC(start, 9, 1));
      to = new Date(Date.UTC(start + 1, 3, 1));
    }
    if (!map.has(id)) map.set(id, { id, label, from: from.toISOString(), to: to.toISOString(), tracks: [] });
    map.get(id)!.tracks.push(t);
  }
  return [...map.values()]
    .filter((c) => c.tracks.length >= minSize)
    .map((c) => ({ ...c, vibe: topGenres(c.tracks.map((t) => t.id), dna, 1)[0] }))
    .sort((a, b) => b.from.localeCompare(a.from));
}
