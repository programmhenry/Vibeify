// Aufrufe der eigenen Server-Routen (/api/ai/*). Der Gemini-Schlüssel bleibt auf dem Server.
import { accessToken } from './auth';
import type { Intent, SongDna, Track } from '../engine/types';

async function post<T>(path: string, body: unknown): Promise<T> {
  const res = await fetch(`/api/ai/${path}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${await accessToken()}` },
    body: JSON.stringify(body),
  });
  const data = await res.json().catch(() => ({}));
  if (res.status === 429) throw new AiLimitError(data.error || 'Das KI-Tageslimit ist erreicht.');
  if (!res.ok) throw new Error(data.error || `KI-Fehler ${res.status}`);
  return data as T;
}

/** Gemini-Tageslimit erreicht: KI-Funktionen pausieren, alles andere läuft weiter. */
export class AiLimitError extends Error {
  readonly limit = true;
}
export const isAiLimit = (e: unknown) => !!(e as AiLimitError)?.limit;

export async function classify(tracks: Track[]): Promise<Record<string, SongDna>> {
  const { dna } = await post<{ dna: Record<string, SongDna> }>('dna', {
    tracks: tracks.map((t) => ({ id: t.id, title: t.name, artist: t.artists.map((a) => a.name).slice(0, 2).join(', '), year: t.album.releaseDate?.slice(0, 4) })),
  });
  return dna;
}

export async function intentFromPrompt(prompt: string, current?: Intent): Promise<Intent> {
  const { intent } = await post<{ intent: Intent }>('intent', { prompt, current });
  return intent;
}

export interface Suggestion {
  title: string;
  artist: string;
  why: string;
  kind: 'tiktok' | 'new' | 'similar';
}

export interface Taste {
  topArtists: string[];
  genres: string[];
  favorites: string[];
  vibe?: string;
}

export async function discoverSongs(taste: Taste, mode: 'tiktok' | 'new' | 'similar' | 'mixed', count = 30) {
  return post<{ items: Suggestion[]; sources: { title?: string; uri?: string }[] }>('discover', { taste, mode, count });
}

/** Strenger KI-Check: Wie gut passt jeder Kandidat (0–10) in diese Playlist? */
export async function vibeCheck(input: { name: string; sample: string[]; rejected: string[]; candidates: { title: string; artist: string }[] }) {
  return post<{ vibe: string; scores: Record<number, number> }>('vibecheck', input);
}
