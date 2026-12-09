// Vorhören: ein Song läuft ab der geschätzten besten Stelle (siehe hook.ts).
// Nochmal derselbe Song = 15 s weiter (oder zurück). App-weit geteilt, damit jede Liste weiß, was gerade läuft.
import { useSyncExternalStore } from 'react';
import type { Track } from '../engine/types';
import { pause, play, seek } from './spotify';
import { SKIP_MS, hookStart, learnHook, learnedShift } from './hook';

interface Now {
  id: string;
  pos: number;
  at: number;
  skipped: boolean;
}

let now: Now | null = null;
const subs = new Set<() => void>();
const set = (n: Now | null) => {
  now = n;
  subs.forEach((f) => f());
};
const subscribe = (f: () => void) => {
  subs.add(f);
  return () => subs.delete(f);
};

/** Spielt den Song ab der besten Stelle; läuft er schon, springt es 15 s weiter (dir -1: zurück). false = kein Spotify-Gerät. */
export async function previewTrack(t: Track, dir: 1 | -1 = 1): Promise<boolean> {
  const cur = now;
  if (cur?.id === t.id) {
    const end = Math.max(0, t.durationMs - 5_000);
    const at = Math.min(cur.pos + (Date.now() - cur.at), end);
    const pos = Math.max(0, Math.min(at + dir * SKIP_MS, end));
    if (await seek(pos)) {
      // Nur der erste Sprung pro Song zählt fürs Lernen, sonst überlernt es.
      if (!cur.skipped) learnHook(dir * SKIP_MS);
      set({ id: t.id, pos, at: Date.now(), skipped: true });
    }
    return true;
  }
  const pos = hookStart(t.durationMs, learnedShift());
  const ok = await play({ uris: [t.uri], positionMs: pos }).catch(() => false);
  if (ok) set({ id: t.id, pos, at: Date.now(), skipped: false });
  return ok;
}

export async function stopPreview() {
  if (!now) return;
  set(null);
  await pause();
}

/** Id des Songs, der gerade vorgehört wird. */
export function usePreviewId(): string | null {
  return useSyncExternalStore(subscribe, () => now?.id ?? null);
}

export const NO_DEVICE = 'Öffne Spotify auf einem Gerät, dann spielt Vibeify dort ab.';
