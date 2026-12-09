// Schätzt, wo ein Song „losgeht“ (erste Hook/Refrain). Spotify gibt die Song-Analyse
// für Apps nicht mehr heraus, deshalb eine Faustregel nach Songlänge, die mitlernt:
// Wer oft weiterspringt, startet künftig etwas später; wer zurückspringt, früher.
const KEY = 'vibeify.hookShift';
const MIN = -20_000;
const MAX = 40_000;

export function hookStart(durationMs: number, shiftMs = 0): number {
  if (!durationMs || durationMs < 60_000) return 0;
  // Kurze TikTok-Edits kommen schneller zur Sache als 4-Minuten-Songs.
  const base = durationMs < 150_000 ? durationMs * 0.25 : Math.min(durationMs * 0.3, 70_000);
  const pos = Math.max(15_000, base + shiftMs);
  return Math.round(Math.min(pos, durationMs - 35_000));
}

export function learnedShift(): number {
  if (typeof localStorage === 'undefined') return 0;
  const v = Number(localStorage.getItem(KEY));
  return Number.isFinite(v) ? v : 0;
}

/** Merkt sich, um wie viel der Start daneben lag (positiv = Hook kam später). */
export function learnHook(deltaMs: number) {
  if (typeof localStorage === 'undefined') return;
  const next = Math.min(MAX, Math.max(MIN, learnedShift() * 0.8 + deltaMs * 0.2));
  localStorage.setItem(KEY, String(Math.round(next)));
}

export const SKIP_MS = 15_000;
