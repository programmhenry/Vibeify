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

export interface DuplicateGroup {
  key: string;
  tracks: Track[];
  keep: Track; // Vorschlag: die zuletzt gelikte Version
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
        const keep = sorted.find((t) => t.isPlayable !== false) ?? sorted[0];
        out.push({ key: `${key}|${Math.round(sorted[0].durationMs / 1000)}`, tracks: sorted, keep });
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
