import { HttpError } from './gemini.js';
import { GENRES, MOODS, SCENES } from '../src/engine/types.js';

// Harte Obergrenzen für alles, was an Gemini geht: begrenzt Kosten und Prompt-Größe.
export const str = (v: unknown, max: number) => (typeof v === 'string' ? v.slice(0, max) : '');
export const strList = (v: unknown, maxItems: number, maxLen: number) =>
  Array.isArray(v) ? v.slice(0, maxItems).map((x) => str(x, maxLen)).filter(Boolean) : [];
export const oneOf = <T extends string>(v: unknown, allowed: readonly T[]) => strList(v, allowed.length, 40).filter((x): x is T => (allowed as readonly string[]).includes(x));
export function int(v: unknown, min: number, max: number, fallback: number) {
  const n = Math.floor(Number(v));
  return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : fallback;
}
export async function body(request: Request, maxBytes = 64_000): Promise<Record<string, unknown>> {
  const text = await request.text();
  if (text.length > maxBytes) throw new HttpError(413, 'Anfrage zu groß.');
  try {
    const data = JSON.parse(text);
    if (data && typeof data === 'object') return data as Record<string, unknown>;
  } catch {
    /* unten */
  }
  throw new HttpError(400, 'Ungültige Anfrage.');
}
export { GENRES, MOODS, SCENES };
