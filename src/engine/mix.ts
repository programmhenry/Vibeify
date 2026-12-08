import { classify } from './status.js';
import { MIN_FIT, feedbackFactor, fit, freshness, repetitionPenalty } from './score.js';
import { type Rng, defaultRng, shuffle, weightedSample } from './random.js';
import type { EngineInput, Intent, PickedTrack, SongDna, Track } from './types.js';

const DAY = 86_400_000;
const MAX_PER_ARTIST = 2;

function primaryArtist(t: Track) {
  return t.artists[0]?.id || t.artists[0]?.name || t.id;
}

function eligible(t: Track, intent: Intent, now: number) {
  if (t.isPlayable === false) return false;
  if (intent.addedBetween) {
    const at = Date.parse(t.addedAt);
    if (at < Date.parse(intent.addedBetween[0]) || at >= Date.parse(intent.addedBetween[1])) return false;
  }
  if (intent.minAgeDays && now - Date.parse(t.addedAt) < intent.minAgeDays * DAY) return false;
  return true;
}

/**
 * Wählt Songs aus den Likes für eine Absicht.
 * Liefert nur den Library-Teil (Länge × (1 − Anteil Neues)); neue Songs mischt `mergeDiscoveries` ein.
 */
export function buildMix(input: EngineInput, intent: Intent, rng: Rng = defaultRng, exclude = new Set<string>()): PickedTrack[] {
  const now = input.now ?? Date.now();
  const status = classify(input.signals);
  const target = Math.max(1, Math.round(intent.length * (1 - intent.discoveryShare)));

  const affinity = new Set(intent.artists ?? []);
  const scored: PickedTrack[] = [];
  for (const t of input.library) {
    if (exclude.has(t.id) || !eligible(t, intent, now)) continue;
    let f = fit(input.dna[t.id], intent);
    if (affinity.size && t.artists.some((a) => affinity.has(a.name.toLowerCase()))) f *= 1.6;
    if (f < MIN_FIT) continue;
    const s = status(t.id);
    const score =
      f * freshness(s, t, now) * feedbackFactor(t.id, input.feedback, intent) * repetitionPenalty(t.id, input.history, now);
    scored.push({ track: t, status: s, score, source: 'library' });
  }

  const artistCount = new Map<string, number>();
  const accept = (p: PickedTrack) => {
    const a = primaryArtist(p.track);
    if ((artistCount.get(a) ?? 0) >= MAX_PER_ARTIST) return false;
    artistCount.set(a, (artistCount.get(a) ?? 0) + 1);
    return true;
  };

  const loopSlots = Math.round(target * intent.loopShare);
  const loops = weightedSample(scored.filter((p) => p.status === 'loop'), (p) => p.score, loopSlots, rng, accept);
  const rest = weightedSample(
    scored.filter((p) => p.status !== 'loop'),
    (p) => p.score,
    target - loops.length,
    rng,
    accept,
  );
  let picked = [...loops, ...rest];
  // Zu wenig Vergessenes/Rotation? Mit weiteren Dauerschleife-Songs auffüllen statt kurz zu bleiben.
  if (picked.length < target) {
    const have = new Set(picked.map((p) => p.track.id));
    picked = picked.concat(
      weightedSample(scored.filter((p) => !have.has(p.track.id)), (p) => p.score, target - picked.length, rng, accept),
    );
  }
  return orderByCurve(picked, input.dna, intent.curve, rng);
}

/** Reihenfolge nach Energie-Kurve; gleiche Künstler stehen nicht direkt hintereinander. */
export function orderByCurve(picks: PickedTrack[], dna: Record<string, SongDna>, curve: Intent['curve'], rng: Rng = defaultRng): PickedTrack[] {
  const e = (p: PickedTrack) => (dna[p.track.id]?.energy ?? 3) + rng() * 0.9;
  const withE = picks.map((p) => ({ p, e: e(p) }));
  let ordered: typeof withE;
  if (curve === 'rise') ordered = withE.sort((a, b) => a.e - b.e);
  else if (curve === 'fall') ordered = withE.sort((a, b) => b.e - a.e);
  else if (curve === 'peak') {
    const asc = withE.sort((a, b) => a.e - b.e);
    const warm = Math.max(1, Math.round(asc.length * 0.12));
    ordered = [...asc.slice(0, warm), ...shuffle(asc.slice(warm), rng)];
  } else ordered = shuffle(withE, rng);
  return spreadArtists(ordered.map((x) => x.p));
}

function spreadArtists(list: PickedTrack[]): PickedTrack[] {
  const a = [...list];
  for (let i = 1; i < a.length; i++) {
    if (primaryArtist(a[i].track) !== primaryArtist(a[i - 1].track)) continue;
    const j = a.findIndex((p, k) => k > i && primaryArtist(p.track) !== primaryArtist(a[i - 1].track));
    if (j > 0) [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

/** Neue Songs gleichmäßig zwischen die Library-Songs streuen. */
export function mergeDiscoveries(library: PickedTrack[], discoveries: PickedTrack[], length: number): PickedTrack[] {
  if (!discoveries.length) return library.slice(0, length);
  const out: PickedTrack[] = [];
  const total = Math.min(length, library.length + discoveries.length);
  const ratio = discoveries.length / Math.max(1, total);
  let li = 0;
  let di = 0;
  for (let i = 0; i < total; i++) {
    const wantDiscovery = di < discoveries.length && (li >= library.length || (di + 1) / (i + 1) <= ratio + 1e-9);
    out.push(wantDiscovery ? discoveries[di++] : library[li++]);
  }
  return out;
}
