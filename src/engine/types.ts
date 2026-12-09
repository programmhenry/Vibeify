// Gemeinsame Typen der Vibe-Engine. Läuft im Browser und in Vercel-Funktionen.

export interface Track {
  id: string;
  uri: string;
  name: string;
  artists: { id: string; name: string }[];
  album: {
    id?: string;
    name: string;
    image?: string;
    imageLarge?: string;
    releaseDate?: string;
    type?: string; // album | single | compilation
    artist?: string; // Hauptkünstler des Albums („Various Artists“ bei Samplern)
  };
  addedAt: string; // ISO, Like-Datum
  durationMs: number;
  isPlayable?: boolean;
  explicit?: boolean;
}

export const GENRES = [
  'deutschrap', 'rap', 'trap', 'drill', 'phonk', 'hiphop-classic', 'rnb', 'pop', 'dance', 'edm',
  'house', 'techno', 'afro', 'latin', 'reggaeton', 'indie', 'rock', 'metal', 'schlager',
  'lofi', 'acoustic', 'soul', 'soundtrack', 'other',
] as const;
export type Genre = (typeof GENRES)[number];

export const SCENES = ['gym', 'run', 'party', 'chill', 'focus', 'car', 'morning', 'night', 'sad', 'romance'] as const;
export type Scene = (typeof SCENES)[number];

export const MOODS = ['aggressive', 'hype', 'happy', 'confident', 'chill', 'melancholic', 'dark', 'romantic', 'dreamy'] as const;
export type Mood = (typeof MOODS)[number];

/** Von Gemini geschätzte Song-Eigenschaften, einmal pro Song gespeichert. */
export interface SongDna {
  energy: number; // 1..5
  mood: Mood;
  genres: Genre[];
  scenes: Scene[];
  viral: 0 | 1 | 2; // 0 nein, 1 großer Hit, 2 TikTok-viral
}

export type Status = 'loop' | 'rotation' | 'forgotten';

export interface ListeningSignals {
  topShort: string[]; // Track-IDs, Top ~4 Wochen (Rang = Index)
  topMedium: string[];
  topLong: string[];
  recent: { id: string; playedAt: string }[];
}

export interface Feedback {
  bangers: Record<string, number>; // id -> Zeitstempel
  nope: Record<string, number>;
}

/** id -> Liste von Zeitstempeln, wann der Song vorgeschlagen wurde. */
export type SuggestionHistory = Record<string, number[]>;

export interface Intent {
  name: string;
  description: string;
  energy: [number, number]; // Zielbereich 1..5
  genres: Genre[]; // leer = egal
  scenes: Scene[];
  moods: Mood[];
  loopShare: number; // 0..1, Anteil Dauerschleife
  discoveryShare: number; // 0..1, Anteil neuer Songs außerhalb der Likes
  length: number;
  curve: 'peak' | 'rise' | 'fall' | 'flat';
  onlyViral?: boolean;
  bangerBias?: boolean; // virale Hits, Flammen und hohe Energie bevorzugen
  addedBetween?: [string, string]; // ISO-Daten, für Zeitkapseln
  minAgeDays?: number; // nur Songs, die mindestens so lange geliked sind
  artists?: string[]; // Künstlernamen (klein), die zum Vibe gehören und bevorzugt werden
  strictMood?: boolean; // Stimmung zählt stark (z. B. beim Erweitern einer sentimentalen Playlist)
}

export interface EngineInput {
  library: Track[];
  dna: Record<string, SongDna>;
  signals: ListeningSignals;
  feedback: Feedback;
  history: SuggestionHistory;
  now?: number;
}

export interface PickedTrack {
  track: Track;
  status: Status;
  score: number;
  source: 'library' | 'discovery';
  reason?: string;
}
