import { classify } from './status.js';
import { feedbackFactor, freshness, repetitionPenalty } from './score.js';
import { buildMix, mergeDiscoveries } from './mix.js';
import { type Rng, defaultRng, shuffle, weightedSample } from './random.js';
import type { EngineInput, Genre, Intent, PickedTrack, Track } from './types.js';

const MONTHS = ['Januar', 'Februar', 'März', 'April', 'Mai', 'Juni', 'Juli', 'August', 'September', 'Oktober', 'November', 'Dezember'];

export function monthName(date: Date) {
  return `${MONTHS[date.getMonth()]} ’${String(date.getFullYear()).slice(2)}`;
}

/**
 * Tägliche Überraschung: nur Vergessenes, ohne Wiederholung, bis alle einmal dran waren.
 * `seen` = IDs, die in dieser Runde schon kamen. Gibt die neue `seen`-Menge mit zurück.
 */
export function dailySurprise(input: EngineInput, seen: Set<string>, length = 30, rng: Rng = defaultRng) {
  const now = input.now ?? Date.now();
  const status = classify(input.signals);
  let pool = input.library.filter((t) => t.isPlayable !== false && status(t.id) === 'forgotten');
  let nextSeen = new Set(seen);
  let fresh = pool.filter((t) => !nextSeen.has(t.id));
  if (fresh.length < length) {
    nextSeen = new Set(); // Runde vorbei: alle waren dran
    fresh = pool;
  }
  const perArtist = new Map<string, number>();
  const picks = weightedSample(
    fresh,
    (t) => freshness('forgotten', t, now) * feedbackFactor(t.id, input.feedback) * (1 + 0.15 * (input.dna[t.id]?.viral ?? 0)),
    length,
    rng,
    (t) => {
      const a = t.artists[0]?.id ?? t.id;
      const n = perArtist.get(a) ?? 0;
      if (n >= 1) return false;
      perArtist.set(a, n + 1);
      return true;
    },
  );
  picks.forEach((t) => nextSeen.add(t.id));
  // Für einen runden Flow: nach Haupt-Genre gruppieren, innerhalb nach Energie.
  const ordered = [...picks].sort((a, b) => {
    const ga = input.dna[a.id]?.genres[0] ?? 'zz';
    const gb = input.dna[b.id]?.genres[0] ?? 'zz';
    return ga === gb ? (input.dna[a.id]?.energy ?? 3) - (input.dna[b.id]?.energy ?? 3) : ga.localeCompare(gb);
  });
  return { tracks: ordered, seen: nextSeen };
}

/** Lieblings-Genres aus einer Menge von Songs (für Monats-Playlist und Entdecken). */
export function topGenres(ids: string[], dna: EngineInput['dna'], n = 4): Genre[] {
  const count = new Map<Genre, number>();
  for (const id of ids) for (const g of dna[id]?.genres ?? []) count.set(g, (count.get(g) ?? 0) + 1);
  return [...count.entries()].sort((a, b) => b[1] - a[1]).slice(0, n).map(([g]) => g).filter((g) => g !== 'other');
}

/**
 * Monats-Playlist: 12 Banger aus den Top 4 Wochen, 8 vergessene Banger im aktuellen Geschmack,
 * Rest neue Songs (TikTok, Neuerscheinungen, Ähnliches).
 */
export function monthlyMix(
  input: EngineInput,
  topShortTracks: Track[],
  discoveries: PickedTrack[],
  length = 40,
  rng: Rng = defaultRng,
): { intent: Intent; tracks: PickedTrack[] } {
  const date = new Date(input.now ?? Date.now());
  const fav = topShortTracks
    .slice(0, 25)
    .sort((a, b) => Number(!!input.feedback.bangers[b.id]) - Number(!!input.feedback.bangers[a.id]))
    .filter((t) => !input.feedback.nope[t.id])
    .slice(0, 12)
    .map<PickedTrack>((t) => ({ track: t, status: 'loop', score: 1, source: 'library', reason: 'Oft gehört im letzten Monat' }));

  const genres = topGenres(topShortTracks.map((t) => t.id), input.dna);
  const intent: Intent = {
    name: monthName(date),
    description: `Deine Banger aus dem letzten Monat, vergessene Perlen und neue Songs. Automatisch von Vibeify, ${monthName(date)}.`,
    energy: [3, 5],
    genres,
    scenes: [],
    moods: [],
    loopShare: 0,
    discoveryShare: 0,
    length: 8,
    curve: 'flat',
    bangerBias: true,
    minAgeDays: 90,
  };
  const have = new Set(fav.map((p) => p.track.id));
  const forgotten = buildMix(input, intent, rng, have)
    .filter((p) => p.status !== 'loop')
    .map((p) => ({ ...p, reason: 'Vergessener Banger' }));

  const library = shuffle([...fav, ...forgotten], rng);
  const newOnes = discoveries.filter((d) => !have.has(d.track.id)).slice(0, Math.max(0, length - library.length));
  return { intent: { ...intent, length, discoveryShare: newOnes.length / length }, tracks: mergeDiscoveries(library, newOnes, length) };
}

export interface RefreshPlan {
  keep: PickedTrack[];
  add: PickedTrack[];
  removed: Track[];
}

/**
 * Playlist auffrischen: Banger und Vergessenes bleiben, totgehörte Songs werden ersetzt.
 * Höchstens `loopShare` der Playlist darf Dauerschleife bleiben (Flammen zählen nicht mit).
 */
export function refreshPlaylist(input: EngineInput, current: Track[], intent: Intent, rng: Rng = defaultRng): RefreshPlan {
  const now = input.now ?? Date.now();
  const status = classify(input.signals);
  const keep: PickedTrack[] = [];
  const loops: PickedTrack[] = [];
  const removed: Track[] = [];
  for (const t of current) {
    const s = status(t.id);
    const p: PickedTrack = { track: t, status: s, score: 1, source: 'library' };
    if (input.feedback.nope[t.id] || t.isPlayable === false) removed.push(t);
    else if (s === 'loop' && !input.feedback.bangers[t.id]) loops.push(p);
    else keep.push(p);
  }
  const loopKeep = Math.round(current.length * intent.loopShare);
  const keptLoops = weightedSample(loops, (p) => repetitionPenalty(p.track.id, input.history, now), loopKeep, rng);
  const keptIds = new Set(keptLoops.map((p) => p.track.id));
  for (const p of loops) if (!keptIds.has(p.track.id)) removed.push(p.track);

  const exclude = new Set(current.map((t) => t.id));
  const need = Math.max(0, current.length - keep.length - keptLoops.length);
  const add = need
    ? buildMix(input, { ...intent, length: need, discoveryShare: 0, loopShare: 0 }, rng, exclude).map((p) => ({ ...p, reason: 'Neu dazu' }))
    : [];
  return { keep: [...keep, ...keptLoops], add, removed };
}
