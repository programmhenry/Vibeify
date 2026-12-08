/** Kleiner, deterministischer Zufallsgenerator (für Tests mit festem Startwert). */
export type Rng = () => number;

export function seeded(seed: number): Rng {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export const defaultRng: Rng = Math.random;

/**
 * Gewichtete Zufallsauswahl ohne Zurücklegen (Efraimidis–Spirakis).
 * Liefert die Elemente in Ziehungsreihenfolge; `accept` kann Elemente ablehnen (z. B. Künstler-Limit).
 */
export function weightedSample<T>(
  items: T[],
  weight: (item: T) => number,
  count: number,
  rng: Rng = defaultRng,
  accept: (item: T, chosen: T[]) => boolean = () => true,
): T[] {
  const keyed = items
    .map((item) => {
      const w = weight(item);
      return { item, key: w > 0 ? Math.pow(rng(), 1 / w) : -1 };
    })
    .filter((k) => k.key >= 0)
    .sort((a, b) => b.key - a.key);
  const chosen: T[] = [];
  for (const k of keyed) {
    if (chosen.length >= count) break;
    if (accept(k.item, chosen)) chosen.push(k.item);
  }
  return chosen;
}

export function shuffle<T>(items: T[], rng: Rng = defaultRng): T[] {
  const a = [...items];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}
