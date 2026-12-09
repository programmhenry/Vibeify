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
  {
    id: 'deutschrap',
    title: 'Deutschrap',
    cover: 'Deutsch­rap',
    blurb: 'Nur Deutschrap, alt und neu.',
    palette: { bg: '#111111', dot: '#2A2A2A', ink: '#FF3B30' },
    intent: { ...base, name: 'Deutschrap', description: 'Deutschrap aus deinen Likes, dazu Neues aus der Szene.', genres: ['deutschrap'], energy: [2, 5], discoveryShare: 0.2, length: 60, curve: 'peak' },
  },
  {
    id: 'sad',
    title: 'Herzschmerz',
    cover: 'Herz­schmerz',
    blurb: 'Melancholisch, ehrlich, leise.',
    palette: { bg: '#2B3A55', dot: '#4A5D82', ink: '#DCE6FF' },
    intent: { ...base, name: 'Herzschmerz', description: 'Für die Abende, an denen es weh tun darf.', energy: [1, 3], scenes: ['sad', 'night'], moods: ['melancholic', 'dreamy'], strictMood: true, length: 50, curve: 'flat' },
  },
  {
    id: 'winter',
    title: 'Winterabend',
    cover: 'Winter­abend',
    blurb: 'Dunkel draußen, warm drinnen.',
    palette: { bg: '#E9EEF5', dot: '#FFFFFF', ink: '#1E3A5F' },
    intent: { ...base, name: 'Winterabend', description: 'Ruhig, warm und ein bisschen melancholisch – für dunkle Winterabende.', energy: [1, 3], scenes: ['night', 'chill'], moods: ['dreamy', 'melancholic', 'romantic', 'chill'], discoveryShare: 0.15, length: 50, curve: 'fall' },
  },
  {
    id: 'morning',
    title: 'Guten Morgen',
    cover: 'Guten Morgen',
    blurb: 'Langsam wach, dann gute Laune.',
    palette: { bg: '#FFB86B', dot: '#FFD3A1', ink: '#4A2300' },
    intent: { ...base, name: 'Guten Morgen', description: 'Startet sanft und wird mit jedem Song wacher.', energy: [2, 4], scenes: ['morning'], moods: ['happy', 'chill', 'confident'], length: 40, curve: 'rise' },
  },
  {
    id: 'date',
    title: 'Date Night',
    cover: 'Date Night',
    blurb: 'Romantisch, smooth, nicht kitschig.',
    palette: { bg: '#B3123E', dot: '#E0436B', ink: '#FFFFFF' },
    intent: { ...base, name: 'Date Night', description: 'Smoothe, romantische Songs für zu zweit.', energy: [1, 3], scenes: ['romance', 'night'], moods: ['romantic', 'dreamy', 'chill'], strictMood: true, length: 45, curve: 'flat' },
  },
  {
    id: 'rnb',
    title: 'Late Night R&B',
    cover: 'Late Night R&B',
    blurb: 'R&B und Soul nach Mitternacht.',
    palette: { bg: '#3B1F4A', dot: '#5E3675', ink: '#F5D0FF' },
    intent: { ...base, name: 'Late Night R&B', description: 'R&B und Soul für spät in der Nacht.', genres: ['rnb', 'soul'], energy: [1, 4], scenes: ['night'], discoveryShare: 0.2, length: 50, curve: 'flat' },
  },
  {
    id: 'phonk',
    title: 'Phonk & Drift',
    cover: 'Phonk',
    blurb: 'Cowbells, Bass, Vollgas.',
    palette: { bg: '#0B0B0F', dot: '#1F1F2B', ink: '#B388FF' },
    intent: { ...base, name: 'Phonk & Drift', description: 'Phonk, Trap und Drill mit maximalem Druck.', genres: ['phonk', 'trap', 'drill'], energy: [4, 5], moods: ['aggressive', 'dark', 'hype'], discoveryShare: 0.25, length: 45, curve: 'peak' },
  },
  {
    id: 'throwback',
    title: 'Throwback',
    cover: 'Throw­back',
    blurb: 'Deine Likes von vor Jahren.',
    palette: { bg: '#F2E8D5', dot: '#FFF6E5', ink: '#7A4B12' },
    intent: { ...base, name: 'Throwback', description: 'Songs, die du vor mindestens drei Jahren geliked hast.', loopShare: 0, minAgeDays: 1095, bangerBias: true, length: 60, curve: 'peak' },
  },
  {
    id: 'fresh',
    title: 'Neu für dich',
    cover: 'Neu für dich',
    blurb: 'Fast nur Songs, die du noch nicht kennst.',
    palette: { bg: '#00B3A4', dot: '#4FD8CC', ink: '#FFFFFF' },
    intent: { ...base, name: 'Neu für dich', description: 'Trends, Neuerscheinungen und Künstler wie deine – nur wenig Bekanntes.', loopShare: 0, discoveryShare: 0.7, length: 50, curve: 'flat' },
  },
  {
    id: 'cruising',
    title: 'Cruising',
    cover: 'Cruising',
    blurb: 'Sonne, offene Straße, entspannt nach vorn.',
    palette: { bg: '#FF8A3D', dot: '#FFB37D', ink: '#FFFFFF' },
    intent: { ...base, name: 'Cruising', description: 'Entspannt fahren mit gutem Flow – nicht zu hart, nicht zu ruhig.', energy: [2, 4], scenes: ['car'], moods: ['confident', 'happy', 'dreamy', 'chill'], length: 60, curve: 'flat' },
  },
  {
    id: 'motivation',
    title: 'Motivation',
    cover: 'I made it',
    blurb: 'Main-Character-Moment, Kopf hoch.',
    palette: { bg: '#C9A227', dot: '#E5C65A', ink: '#1A1400' },
    intent: { ...base, name: 'Motivation', description: 'Songs für den „I made it“-Moment: Selbstbewusst, episch, nach vorn.', energy: [3, 5], moods: ['confident', 'hype'], bangerBias: true, length: 50, curve: 'rise' },
  },
  {
    id: 'goodvibes',
    title: 'Gute Laune',
    cover: 'Gute Laune',
    blurb: 'Nur Songs, die gute Laune machen.',
    palette: { bg: '#FFD93D', dot: '#FFE98A', ink: '#4A3300' },
    intent: { ...base, name: 'Gute Laune', description: 'Sonnige, leichte Songs, bei denen man mitsingt.', energy: [3, 5], moods: ['happy', 'hype'], length: 60, curve: 'flat' },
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
  [/sad|herz|heartbreak|traurig|melanch/i, 'sad', 'sad'],
  [/morgen|morning|wake/i, 'morning', 'morning'],
  [/date|love|liebe|romant/i, 'romance', 'date'],
];

/** Erkennt an einem Playlist-Namen (z. B. „Gym“, „Running 2024“), welches Preset passt. */
export function presetForPlaylistName(name: string): Preset | undefined {
  const hit = KEYWORDS.find(([re]) => re.test(name));
  return hit ? presetById(hit[2]) : undefined;
}

/** Länge der automatischen Playlists. */
export const DAILY_LENGTH = 50;
export const MONTHLY_LENGTH = 60;
