import type { Intent, Scene } from './types.js';

const base: Omit<Intent, 'name' | 'description'> = {
  energy: [1, 5],
  genres: [],
  scenes: [],
  moods: [],
  loopShare: 0.15,
  discoveryShare: 0,
  length: 50,
  curve: 'flat',
};

export interface Preset {
  id: string;
  title: string;
  cover: string; // Text auf dem Cover
  blurb: string;
  palette: { bg: string; dot: string; ink: string };
  intent: Intent;
}

export const PRESETS: Preset[] = [
  {
    id: 'forgotten-bangers',
    title: 'Vergessene Banger',
    cover: 'Vergessene Banger',
    blurb: 'Mal gefeiert, lange nicht mehr gelaufen.',
    palette: { bg: '#FF5A36', dot: '#FF8A6B', ink: '#FFFFFF' },
    intent: { ...base, name: 'Vergessene Banger', description: 'Songs, die du mal gefeiert hast und die seit Monaten nicht mehr liefen.', energy: [3, 5], loopShare: 0, minAgeDays: 150, bangerBias: true, length: 60, curve: 'peak' },
  },
  {
    id: 'tiktok',
    title: 'TikTok-Banger',
    cover: 'For You Page',
    blurb: 'Virale Hits aus deinen Likes plus was gerade trendet.',
    palette: { bg: '#E8336D', dot: '#FF6E9B', ink: '#FFFFFF' },
    intent: { ...base, name: 'TikTok-Banger', description: 'Die viralen Hits aus deinen Likes, dazu was gerade auf TikTok läuft.', onlyViral: true, bangerBias: true, discoveryShare: 0.3, length: 50, curve: 'peak' },
  },
  {
    id: 'gym',
    title: 'Gym · Push',
    cover: 'Gym',
    blurb: 'Hart, laut, hoher Druck.',
    palette: { bg: '#141414', dot: '#2C2C2E', ink: '#D7FF3A' },
    intent: { ...base, name: 'Gym · Push', description: 'Harter Druck für schwere Sätze. Deine Flammen zählen doppelt.', energy: [4, 5], scenes: ['gym'], moods: ['aggressive', 'hype', 'confident', 'dark'], bangerBias: true, length: 45, curve: 'peak' },
  },
  {
    id: 'run',
    title: 'Running',
    cover: 'Running',
    blurb: 'Gleichmäßiger Flow, steigert sich.',
    palette: { bg: '#1FA971', dot: '#4FD39B', ink: '#FFFFFF' },
    intent: { ...base, name: 'Running', description: 'Gleichmäßiger Flow ohne Durchhänger, steigert sich zum Ende.', energy: [3, 5], scenes: ['run'], moods: ['hype', 'happy', 'confident'], length: 50, curve: 'rise' },
  },
  {
    id: 'party',
    title: 'Vorglühen',
    cover: 'Vorglühen',
    blurb: 'Party-Energie, alle singen mit.',
    palette: { bg: '#6E3AFF', dot: '#9A78FF', ink: '#FFFFFF' },
    intent: { ...base, name: 'Vorglühen', description: 'Party-Songs zum Mitgrölen, mit den Bangern von früher.', energy: [4, 5], scenes: ['party'], moods: ['hype', 'happy'], bangerBias: true, length: 60, curve: 'peak' },
  },
  {
    id: 'car',
    title: 'Nachtfahrt',
    cover: 'Nacht­fahrt',
    blurb: 'Fenster runter, Bass hoch.',
    palette: { bg: '#3D5AFE', dot: '#7C8CFF', ink: '#FFFFFF' },
    intent: { ...base, name: 'Nachtfahrt', description: 'Für die Fahrt durch die Nacht.', energy: [2, 4], scenes: ['car', 'night'], moods: ['dreamy', 'confident', 'melancholic', 'chill'], length: 50, curve: 'flat' },
  },
  {
    id: 'chill',
    title: 'Runterkommen',
    cover: 'Runter­kommen',
    blurb: 'Ruhig, warm, ohne Skippen.',
    palette: { bg: '#FFC73A', dot: '#FFDD80', ink: '#3A2A00' },
    intent: { ...base, name: 'Runterkommen', description: 'Ruhige Songs zum Abschalten.', energy: [1, 3], scenes: ['chill', 'night'], moods: ['chill', 'dreamy', 'romantic', 'melancholic'], length: 50, curve: 'fall' },
  },
  {
    id: 'focus',
    title: 'Fokus',
    cover: 'Fokus',
    blurb: 'Kein Ablenken, gleichmäßiger Puls.',
    palette: { bg: '#8E8E93', dot: '#AEAEB2', ink: '#FFFFFF' },
    intent: { ...base, name: 'Fokus', description: 'Gleichmäßiger Puls zum Arbeiten und Lernen.', energy: [2, 3], scenes: ['focus'], moods: ['chill', 'dreamy'], length: 80, curve: 'flat' },
  },
];

export const presetById = (id: string) => PRESETS.find((p) => p.id === id);

const KEYWORDS: [RegExp, Scene, string][] = [
  [/gym|pump|workout|lift|training|kraft|push|pull|legs|beine/i, 'gym', 'gym'],
  [/run|lauf|jogg|cardio|cycling|rad/i, 'run', 'run'],
  [/party|vorgl|club|feiern|rave/i, 'party', 'party'],
  [/auto|car|drive|fahrt|road/i, 'car', 'car'],
  [/chill|relax|entspann|sleep|schlaf|abend/i, 'chill', 'chill'],
  [/focus|fokus|lernen|study|work|arbeit|deep/i, 'focus', 'focus'],
];

/** Erkennt an einem Playlist-Namen (z. B. „Gym“, „Running 2024“), welches Preset passt. */
export function presetForPlaylistName(name: string): Preset | undefined {
  const hit = KEYWORDS.find(([re]) => re.test(name));
  return hit ? presetById(hit[2]) : undefined;
}

/** Länge der automatischen Playlists. */
export const DAILY_LENGTH = 50;
export const MONTHLY_LENGTH = 60;
