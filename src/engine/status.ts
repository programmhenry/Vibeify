import type { ListeningSignals, Status, Track } from './types.js';

/** Ordnet jeden Song einem Status zu: Dauerschleife, Rotation oder Vergessen. */
export function classify(signals: ListeningSignals): (id: string) => Status {
  const short = new Set(signals.topShort);
  const rotation = new Set([...signals.topMedium, ...signals.topLong]);
  const plays = new Map<string, number>();
  for (const r of signals.recent) plays.set(r.id, (plays.get(r.id) ?? 0) + 1);
  return (id) => {
    if (short.has(id) || (plays.get(id) ?? 0) >= 2) return 'loop';
    if (rotation.has(id) || plays.has(id)) return 'rotation';
    return 'forgotten';
  };
}

export interface LibraryPulse {
  loop: number;
  rotation: number;
  forgotten: number;
  total: number;
}

export function pulse(library: Track[], signals: ListeningSignals): LibraryPulse {
  const status = classify(signals);
  const p: LibraryPulse = { loop: 0, rotation: 0, forgotten: 0, total: library.length };
  for (const t of library) p[status(t.id)]++;
  return p;
}
