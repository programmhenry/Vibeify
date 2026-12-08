import type { Feedback, Intent, SongDna, Status, SuggestionHistory, Track } from './types.js';

const DAY = 86_400_000;
export const MIN_FIT = 0.3;

/** Wie gut passt ein Song zur Absicht? 0 = gar nicht, ~1 = genau richtig, >1 = Volltreffer. */
export function fit(dna: SongDna | undefined, intent: Intent): number {
  if (!dna) return intent.genres.length || intent.scenes.length || intent.onlyViral ? 0.32 : 0.6;
  if (intent.onlyViral && dna.viral < 2) return 0;

  const [lo, hi] = intent.energy;
  const dist = dna.energy < lo ? lo - dna.energy : dna.energy > hi ? dna.energy - hi : 0;
  let f = Math.max(0, 1 - 0.4 * dist);

  if (intent.genres.length) f *= dna.genres.some((g) => intent.genres.includes(g)) ? 1.15 : 0.3;
  if (intent.scenes.length) f *= dna.scenes.some((s) => intent.scenes.includes(s)) ? 1.2 : 0.55;
  if (intent.moods.length) f *= intent.moods.includes(dna.mood) ? 1.15 : intent.strictMood ? 0.35 : 0.8;
  if (intent.bangerBias) f *= 1 + 0.25 * dna.viral + (dna.energy >= 4 ? 0.15 : 0);
  return f;
}

/** Frische nach Status; Vergessenes, das lange geliked ist, bekommt einen kleinen Bonus. */
export function freshness(status: Status, track: Track, now: number): number {
  if (status === 'loop') return 0.6; // Menge wird über die Quote gesteuert
  if (status === 'rotation') return 0.7;
  const days = (now - Date.parse(track.addedAt)) / DAY;
  return 1 + Math.min(0.3, Math.max(0, days - 180) / 1500);
}

/** Strafe für kürzlich Vorgeschlagenes: halbiert sich alle 10 Tage. */
export function repetitionPenalty(id: string, history: SuggestionHistory, now: number): number {
  const times = history[id];
  if (!times?.length) return 1;
  const last = Math.max(...times);
  const days = Math.max(0, (now - last) / DAY);
  let p = 1 - 0.85 * Math.pow(0.5, days / 10);
  const recentCount = times.filter((t) => now - t < 60 * DAY).length;
  if (recentCount >= 3) p *= 0.7;
  return Math.max(0.03, p);
}

export function feedbackFactor(id: string, feedback: Feedback, intent?: Intent): number {
  if (feedback.nope[id]) return 0.05;
  if (feedback.bangers[id]) return intent?.bangerBias ? 2 : 1.6;
  return 1;
}
