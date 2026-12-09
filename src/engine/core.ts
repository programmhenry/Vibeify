// Feste Playlists („Gym“, „Cruising“, „Motivation“, „Gute Laune“): einmal angelegt, jede Woche aufgefrischt.
// Läuft im Browser (Anlegen) und in der Server-Automatik (wöchentliches Auffrischen).
import type { Track } from './types.js';
import { songKey } from './cleanup.js';
import { defaultRng, type Rng } from './random.js';

export interface CoreDef {
  id: string; // = Preset-Id
  name: string; // Name in Spotify
  length: number;
  /** Suchen für öffentliche Playlists, aus denen frische Songs kommen. */
  queries: (year: number) => string[];
  /** Eigene alte Playlists zum Thema (Name), aus denen Songs übernommen werden. */
  match: RegExp;
}

export const CORE: CoreDef[] = [
  { id: 'gym', name: 'Gym', length: 60, queries: (y) => [`gym motivation ${y}`, 'gym phonk', 'gym deutschrap', `workout hits ${y}`, 'tiktok gym edits'], match: /gym|pump|workout|lift|training|kraft|push|pull|legs/i },
  { id: 'cruising', name: 'Cruising', length: 60, queries: (y) => ['cruising songs', 'autofahrt playlist', `roadtrip hits ${y}`, 'summer drive', 'sunset drive'], match: /cruis|drive|driving|fahrt|road|auto\b|car\b/i },
  { id: 'motivation', name: 'Motivation', length: 50, queries: () => ['motivation songs', 'i made it songs', 'main character energy', 'motivation deutschrap', 'winner mentality'], match: /motiv|made it|grind|hustle|winner|erfolg|mindset/i },
  { id: 'goodvibes', name: 'Gute Laune', length: 60, queries: (y) => ['gute laune', `good vibes ${y}`, 'feel good hits', 'happy songs', 'gute laune deutsch'], match: /gute laune|good vibe|happy|feel good|sommer|summer/i },
];
export const coreById = (id: string) => CORE.find((c) => c.id === id);

export interface CoreInput {
  length: number;
  /** Aus den Likes, passend zur Vorlage (bester zuerst). */
  library: Track[];
  /** Aus alten eigenen Playlists zum selben Thema (z. B. frühere Gym-Playlists). */
  legacy: Track[];
  /** Frisch aus öffentlichen Themen-Playlists. */
  trends: Track[];
  /** Was jetzt in der Playlist steht (beim Auffrischen). */
  current?: Track[];
  /** URIs, die Vibeify beim letzten Mal eingetragen hat. Alles andere hat der Nutzer selbst hinzugefügt. */
  written?: string[];
  bangers?: Record<string, number>;
  nope?: Record<string, number>;
  /** Anteil, der beim Auffrischen bleibt. */
  keepShare?: number;
  /** Beim Auffrischen bleiben nur Songs, die noch zum Vibe passen (sonst egal) – Flammen immer. */
  stillFits?: (t: Track) => boolean;
  rng?: Rng;
}

const shuffle = <T,>(xs: T[], rng: Rng) => {
  const a = [...xs];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
};

/**
 * Stellt die Playlist zusammen: Selbst Hinzugefügtes bleibt immer, Flammen bleiben, ein Teil des Rests bleibt,
 * der Rest kommt neu – gemischt aus Likes, alten Themen-Playlists und frischen Trends. Keine Fassung doppelt.
 */
export function composeCore(input: CoreInput): { tracks: Track[]; written: string[] } {
  const rng = input.rng ?? defaultRng;
  const nope = input.nope ?? {};
  const bangers = input.bangers ?? {};
  const written = new Set(input.written ?? []);
  const keys = new Set<string>();
  const ok = (t: Track) => !nope[t.id] && t.isPlayable !== false && !keys.has(songKey(t));
  const take = (t: Track, into: Track[]) => {
    keys.add(songKey(t));
    into.push(t);
  };

  const current = input.current ?? [];
  const userAdded = current.filter((t) => !written.has(t.uri));
  const ours = current.filter((t) => written.has(t.uri));
  const keepN = current.length ? Math.round(input.length * (input.keepShare ?? 0.6)) : 0;

  const own: Track[] = [];
  for (const t of userAdded) if (!keys.has(songKey(t))) take(t, own);
  const kept: Track[] = [];
  const keepOrder = [...ours.filter((t) => bangers[t.id]), ...shuffle(ours.filter((t) => !bangers[t.id]), rng)];
  const fits = input.stillFits ?? (() => true);
  for (const t of keepOrder) if (kept.length < keepN && ok(t) && (bangers[t.id] || fits(t))) take(t, kept);

  // Neu auffüllen: abwechselnd aus den drei Quellen, ungefähr 50 % Likes, 25 % alte Playlists, 25 % Trends.
  const need = Math.max(0, input.length - kept.length - own.length);
  const lastTime = new Set(current.map((t) => t.uri));
  const fresh = (xs: Track[]) => xs.filter((t) => !lastTime.has(t.uri));
  const queues = [fresh(input.library), shuffle(fresh(input.legacy), rng), fresh(input.trends)];
  const pattern = [0, 1, 0, 2]; // Likes, Alt, Likes, Trend …
  const added: Track[] = [];
  let step = 0;
  let idle = 0;
  while (added.length < need && idle < pattern.length * 2) {
    const q = queues[pattern[step++ % pattern.length]];
    let got = false;
    while (q.length) {
      const t = q.shift()!;
      if (ok(t)) {
        take(t, added);
        got = true;
        break;
      }
    }
    idle = got ? 0 : idle + 1;
  }

  // Neue Songs verteilt einstreuen statt am Ende zu bündeln; selbst Hinzugefügtes bleibt vorn.
  const mixed = shuffle([...kept, ...added], rng);
  return { tracks: [...own, ...mixed], written: mixed.map((t) => t.uri) };
}

/** Wöchentlich auffrischen: wenn das letzte Mal mindestens 7 Tage her ist. */
export const coreDue = (updated: string | undefined, today: string) => !updated || Date.parse(today) - Date.parse(updated) >= 7 * 86_400_000;
