// Trend-Scout: holt aktuelle TikTok-Trends und Neuerscheinungen aus öffentlichen, von Nutzern
// gepflegten Spotify-Playlists (z. B. „TikTok Songs Dezember 2026“, „Deutschland Viral 50“).
// Ein Song, der in mehreren solcher Listen steht und dort gerade erst dazukam, ist ein echter Trend.
// Läuft im Browser und in der Server-Automatik (deshalb Importe mit .js).
import * as spotify from './spotify.js';
import type { Genre, SongDna, Track } from '../engine/types.js';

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

// ---------- Klassiker: Must-know-Songs eines Genres oder Künstlers ----------

export interface ClassicWorld {
  id: string;
  label: string;
  queries: string[];
  artists: string[]; // Vorschläge zum Antippen
}

export const CLASSIC_WORLDS: ClassicWorld[] = [
  { id: 'us-rap', label: 'Ami-Rap', queries: ['hip hop classics', 'rap classics', 'essential hip hop', 'best rap songs of all time', '2000s hip hop', '2010s rap hits'], artists: ['Kanye West', 'Drake', 'Kendrick Lamar', 'Eminem', 'JAY-Z', 'J. Cole', 'Travis Scott', '50 Cent', 'Lil Wayne', '2Pac', 'The Notorious B.I.G.', 'Nas', 'A$AP Rocky', 'Future'] },
  { id: 'deutschrap', label: 'Deutschrap', queries: ['deutschrap klassiker', 'deutschrap classics', 'deutschrap hymnen', 'beste deutschrap songs', 'deutschrap 2000er'], artists: ['Sido', 'Bushido', 'Kool Savas', 'Haftbefehl', 'Casper', 'Cro', 'Capital Bra', 'RAF Camora', 'Apache 207', 'Kollegah', 'Samy Deluxe', 'K.I.Z'] },
  { id: 'britpop', label: 'Britpop & UK-Indie', queries: ['britpop classics', 'britpop anthems', '90s britpop', 'uk indie classics', 'best of britpop', '80s british indie', 'indie anthems uk'], artists: ['Oasis', 'The Smiths', 'Morrissey', 'Blur', 'Pulp', 'The Verve', 'The Stone Roses', 'Arctic Monkeys', 'The Cure', 'Joy Division', 'New Order', 'Suede', 'Kasabian', 'The Libertines', 'Radiohead', 'The Kooks'] },
  { id: 'ukrap', label: 'UK-Rap', queries: ['uk rap classics', 'uk drill classics', 'best uk rap', 'grime classics'], artists: ['Central Cee', 'Dave', 'Stormzy', 'Skepta', 'Headie One', 'Aitch', 'Little Simz', 'Digga D'] },
  { id: 'deutschpop', label: 'Deutsch-Pop', queries: ['deutschpop klassiker', 'deutsche hits klassiker', 'deutsch pop hymnen', 'neue deutsche welle klassiker'], artists: ['AnnenMayKantereit', 'Provinz', 'Clueso', 'Peter Fox', 'Herbert Grönemeyer', 'Wanda', 'Kraftklub', 'Juli', 'Silbermond'] },
  { id: 'rnb', label: 'R&B', queries: ['rnb classics', 'r&b classics 90s 2000s', 'essential rnb', 'best rnb songs of all time'], artists: ['Usher', 'Beyoncé', 'Frank Ocean', 'The Weeknd', 'SZA', 'Rihanna', 'Chris Brown', 'Alicia Keys', 'Brent Faiyaz', 'Bryson Tiller'] },
  { id: 'trap', label: 'Trap', queries: ['trap classics', 'trap bangers', 'atlanta trap classics', 'best trap songs'], artists: ['Future', 'Young Thug', 'Migos', 'Travis Scott', 'Playboi Carti', '21 Savage', 'Gucci Mane', 'Lil Baby'] },
  { id: 'edm', label: 'House & EDM', queries: ['edm classics', 'house classics', 'festival anthems', 'best edm songs of all time'], artists: ['Avicii', 'Swedish House Mafia', 'Calvin Harris', 'David Guetta', 'Daft Punk', 'Martin Garrix', 'Fisher', 'Fred again..'] },
  { id: 'rock', label: 'Rock', queries: ['rock classics', 'rock anthems', 'best rock songs of all time', 'alternative rock classics'], artists: ['Linkin Park', 'Red Hot Chili Peppers', 'Nirvana', 'Arctic Monkeys', 'Queen', 'AC/DC', 'The Killers', 'Foo Fighters'] },
  { id: 'pop2000', label: 'Pop-Hymnen', queries: ['2000s pop hits', '2010s pop anthems', 'pop classics', 'throwback pop hits'], artists: ['Rihanna', 'Justin Timberlake', 'Lady Gaga', 'Katy Perry', 'Britney Spears', 'Bruno Mars', 'Taylor Swift'] },
  { id: 'afro', label: 'Afrobeats', queries: ['afrobeats classics', 'afrobeats hits', 'best afrobeats songs', 'amapiano hits'], artists: ['Burna Boy', 'Wizkid', 'Davido', 'Rema', 'Tems', 'Ayra Starr'] },
  { id: 'latin', label: 'Latin', queries: ['reggaeton classics', 'reggaeton viejo', 'latin hits classics', 'best reggaeton songs'], artists: ['Bad Bunny', 'Daddy Yankee', 'J Balvin', 'Karol G', 'Ozuna', 'Feid'] },
];

export interface ClassicHit {
  track: Track;
  lists: number;
  of: number;
  artist?: string; // gesetzt bei Künstler-Klassikern
}

const lower = (s: string) => s.toLowerCase();

/** Rangliste aus mehreren „Best of“-Listen: je öfter ein Song auftaucht, desto mehr Must-know. */
export function rankClassics(lists: TrendList[], artist?: string): ClassicHit[] {
  const byKey = new Map<string, { track: Track; lists: Set<string> }>();
  for (const list of lists)
    for (const { track } of list.items) {
      if (artist && !track.artists.some((a) => lower(a.name) === lower(artist))) continue;
      const k = key(track);
      const e = byKey.get(k) ?? { track, lists: new Set<string>() };
      e.lists.add(list.name);
      byKey.set(k, e);
    }
  return [...byKey.values()]
    .map((e) => ({ track: e.track, lists: e.lists.size, of: lists.length, artist }))
    .filter((h) => h.lists >= 2 || lists.length < 3)
    .sort((a, b) => b.lists - a.lists);
}

async function readLists(queries: string[], perQuery: number, max: number): Promise<TrendList[]> {
  const found = await Promise.all(queries.map((q) => spotify.searchPlaylists(q, 6).catch(() => [] as spotify.PublicPlaylist[])));
  const seen = new Set<string>();
  const picked: spotify.PublicPlaylist[] = [];
  for (const results of found) {
    let taken = 0;
    for (const p of results) {
      if (taken >= perQuery || seen.has(p.id) || p.ownerId === 'spotify' || p.total < 15) continue;
      seen.add(p.id);
      picked.push(p);
      taken++;
    }
  }
  const out: TrendList[] = [];
  await Promise.all(
    picked.slice(0, max).map(async (p) => {
      const items = await spotify.playlistHead(p.id, 100).catch(() => []);
      if (items.length) out.push({ name: p.id, items });
    }),
  );
  return out;
}

/** Must-know-Songs: aus Genre-Klassiker-Listen und „Essentials/Best of“-Listen der gewählten Künstler. */
export async function scoutClassics(opts: { world?: ClassicWorld; artists?: string[]; perArtist?: number; perWorld?: number }): Promise<ClassicHit[]> {
  const jobs: Promise<ClassicHit[]>[] = [];
  if (opts.world) jobs.push(readLists(opts.world.queries, 2, 12).then((l) => rankClassics(l).slice(0, opts.perWorld ?? 40)));
  for (const a of opts.artists ?? [])
    jobs.push(readLists([`${a} essentials`, `best of ${a}`, `${a} classics`, `${a} greatest hits`], 3, 10).then((l) => rankClassics(l, a).slice(0, opts.perArtist ?? 10)));
  const groups = await Promise.all(jobs.map((j) => j.catch(() => [] as ClassicHit[])));
  // Reißverschluss: abwechselnd aus allen Gruppen, damit nicht 10× Kanye am Stück kommt.
  const out: ClassicHit[] = [];
  const seen = new Set<string>();
  for (let i = 0; groups.some((g) => i < g.length); i++)
    for (const g of groups) {
      const h = g[i];
      if (h && !seen.has(key(h.track))) {
        seen.add(key(h.track));
        out.push(h);
      }
    }
  return out;
}

/** Welche Klassiker-Welten zu welchem Song-DNA-Genre passen. */
const GENRE_WORLDS: Partial<Record<Genre, string[]>> = {
  deutschrap: ['deutschrap'],
  rap: ['us-rap', 'ukrap'],
  'hiphop-classic': ['us-rap'],
  trap: ['trap'],
  drill: ['ukrap', 'trap'],
  phonk: ['trap'],
  rnb: ['rnb'],
  soul: ['rnb'],
  pop: ['pop2000', 'deutschpop'],
  dance: ['edm'],
  edm: ['edm'],
  house: ['edm'],
  techno: ['edm'],
  afro: ['afro'],
  latin: ['latin'],
  reggaeton: ['latin'],
  indie: ['britpop', 'rock'],
  rock: ['rock', 'britpop'],
  metal: ['rock'],
  acoustic: ['deutschpop'],
};

/** Persönlicher Einstieg: Welten nach deinen Genres sortiert, dazu deine meistgelikten Künstler. */
export function personalClassics(library: Track[], dna: Record<string, SongDna>, topN = 16): { worlds: string[]; artists: string[] } {
  const g = new Map<string, number>();
  const a = new Map<string, number>();
  for (const t of library) {
    for (const genre of dna[t.id]?.genres ?? []) for (const w of GENRE_WORLDS[genre] ?? []) g.set(w, (g.get(w) ?? 0) + 1);
    const name = t.artists[0]?.name;
    if (name) a.set(name, (a.get(name) ?? 0) + 1);
  }
  const worlds = [...g].sort((x, y) => y[1] - x[1]).map(([w]) => w);
  const artists = [...a]
    .filter(([, n]) => n >= 2)
    .sort((x, y) => y[1] - x[1])
    .slice(0, topN)
    .map(([n]) => n);
  return { worlds, artists };
}
