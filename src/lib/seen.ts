// Merkt sich, welche Songs in Entdecken schon bewertet wurden – die kommen erst nach ein paar Wochen wieder.
import { songKey } from '../engine/cleanup';
import type { Track } from '../engine/types';

const KEY = 'vibeify.seen';
export const SEEN_DAYS = 28;
const MAX = 6000;

type Seen = Record<string, number>;
let cache: Seen | null = null;

function load(now = Date.now()): Seen {
  if (cache) return cache;
  let raw: Seen = {};
  try {
    raw = JSON.parse(localStorage.getItem(KEY) ?? '{}') as Seen;
  } catch {
    raw = {};
  }
  const cutoff = now - SEEN_DAYS * 86_400_000;
  cache = Object.fromEntries(Object.entries(raw).filter(([, t]) => typeof t === 'number' && t > cutoff));
  return cache;
}

function save(s: Seen) {
  const entries = Object.entries(s);
  const trimmed = entries.length > MAX ? Object.fromEntries(entries.sort((a, b) => b[1] - a[1]).slice(0, MAX)) : s;
  cache = trimmed;
  try {
    localStorage.setItem(KEY, JSON.stringify(trimmed));
  } catch {
    /* voll – egal */
  }
}

const keys = (t: Track) => [t.id, songKey(t)];

export function wasSeen(t: Track, now = Date.now()): boolean {
  const s = load(now);
  return keys(t).some((k) => s[k] !== undefined);
}

export function markSeen(t: Track, now = Date.now()) {
  const s = { ...load(now) };
  for (const k of keys(t)) s[k] = now;
  save(s);
}

export function unmarkSeen(t: Track) {
  const s = { ...load() };
  for (const k of keys(t)) delete s[k];
  save(s);
}

/** Nur für Tests. */
export function resetSeenCache() {
  cache = null;
}
