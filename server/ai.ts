import { generateJson } from './gemini.js';
import { GENRES, MOODS, SCENES, type Intent, type SongDna } from '../src/engine/types.js';

// ---------- Song-DNA ----------

export interface DnaRequestTrack {
  id: string;
  title: string;
  artist: string;
  year?: string;
}

const dnaSchema = {
  type: 'object',
  properties: {
    items: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          i: { type: 'integer', description: 'Index aus der Liste' },
          e: { type: 'integer', minimum: 1, maximum: 5, description: 'Energie 1 ruhig … 5 maximal' },
          m: { type: 'string', enum: [...MOODS] },
          g: { type: 'array', items: { type: 'string', enum: [...GENRES] }, maxItems: 2 },
          s: { type: 'array', items: { type: 'string', enum: [...SCENES] }, maxItems: 4 },
          v: { type: 'integer', minimum: 0, maximum: 2, description: '0 normal, 1 großer Hit, 2 viral auf TikTok/Reels' },
        },
        required: ['i', 'e', 'm', 'g', 's', 'v'],
      },
    },
  },
  required: ['items'],
};

export async function classifyDna(tracks: DnaRequestTrack[]): Promise<Record<string, SongDna>> {
  const list = tracks.map((t, i) => `${i}|${t.title}|${t.artist}|${t.year ?? ''}`).join('\n');
  const { data } = await generateJson<{ items: { i: number; e: number; m: SongDna['mood']; g: SongDna['genres']; s: SongDna['scenes']; v: 0 | 1 | 2 }[] }>({
    system:
      'Du bist ein Musik-Experte mit enzyklopädischem Wissen über Songs (international und Deutschrap). ' +
      'Schätze für jeden Song Energie, Stimmung, Genre, passende Situationen und ob er ein großer Hit oder auf TikTok/Reels viral war. ' +
      'Szenen: gym = Krafttraining, run = Laufen, party, chill, focus = Arbeiten/Lernen, car = Autofahrt, morning, night, sad, romance. ' +
      'Kennst du einen Song nicht, schätze anhand von Künstler und Titel. Antworte für JEDEN Index.',
    prompt: `Songs (Index|Titel|Künstler|Jahr):\n${list}`,
    schema: dnaSchema,
    temperature: 0.2,
    tier: 'bulk',
  });
  const out: Record<string, SongDna> = {};
  for (const it of data.items ?? []) {
    const t = tracks[it.i];
    if (!t) continue;
    out[t.id] = {
      energy: Math.min(5, Math.max(1, Math.round(it.e))),
      mood: MOODS.includes(it.m) ? it.m : 'happy',
      genres: (it.g ?? []).filter((g) => GENRES.includes(g)).slice(0, 2),
      scenes: (it.s ?? []).filter((s) => SCENES.includes(s)).slice(0, 4),
      viral: it.v === 2 ? 2 : it.v === 1 ? 1 : 0,
    };
  }
  return out;
}

// ---------- Freie Beschreibung -> Absicht ----------

const intentSchema = {
  type: 'object',
  properties: {
    name: { type: 'string', description: 'Kurzer, schöner Playlist-Name, max. 4 Wörter' },
    description: { type: 'string', description: 'Ein Satz, Deutsch, locker' },
    energyMin: { type: 'integer', minimum: 1, maximum: 5 },
    energyMax: { type: 'integer', minimum: 1, maximum: 5 },
    genres: { type: 'array', items: { type: 'string', enum: [...GENRES] } },
    scenes: { type: 'array', items: { type: 'string', enum: [...SCENES] } },
    moods: { type: 'array', items: { type: 'string', enum: [...MOODS] } },
    curve: { type: 'string', enum: ['peak', 'rise', 'fall', 'flat'] },
    onlyViral: { type: 'boolean' },
    bangerBias: { type: 'boolean' },
    discoveryShare: { type: 'number', minimum: 0, maximum: 0.6, description: 'Anteil neuer Songs außerhalb der Likes; 0 wenn nicht verlangt' },
    length: { type: 'integer', minimum: 10, maximum: 150, description: 'Anzahl Songs; ohne Angabe 50' },
  },
  required: ['name', 'description', 'energyMin', 'energyMax', 'genres', 'scenes', 'moods', 'curve', 'onlyViral', 'bangerBias', 'discoveryShare', 'length'],
};

export async function parseIntent(prompt: string, current?: Intent): Promise<Intent> {
  const { data } = await generateJson<{
    name: string; description: string; energyMin: number; energyMax: number; genres: Intent['genres']; scenes: Intent['scenes'];
    moods: Intent['moods']; curve: Intent['curve']; onlyViral: boolean; bangerBias: boolean; discoveryShare: number; length: number;
  }>({
    system:
      'Du übersetzt Playlist-Wünsche in eine strukturierte Absicht für eine Auswahl-Engine. Nur Genres/Szenen/Stimmungen setzen, die wirklich gemeint sind; ' +
      'leere Listen bedeuten „egal“. Kurve: peak = schnell hoch und oben halten (Gym, Party), rise = steigend (Laufen), fall = ausklingend, flat = gleichmäßig. ' +
      'bangerBias = true, wenn Hits/Banger/Hype gewünscht sind. discoveryShare > 0 nur, wenn neue/unbekannte Musik gewünscht ist (z. B. „neu“, „entdecken“, „aktuell“, „TikTok-Trends“).',
    prompt: current
      ? `Bisherige Absicht: ${JSON.stringify(current)}\nÄnderungswunsch: "${prompt}"\nGib die angepasste Absicht zurück, Name nur ändern wenn nötig.`
      : `Wunsch: "${prompt}"`,
    schema: intentSchema,
    temperature: 0.4,
  });
  const lo = Math.min(data.energyMin, data.energyMax);
  const hi = Math.max(data.energyMin, data.energyMax);
  return {
    name: data.name,
    description: data.description,
    energy: [lo, hi],
    genres: data.genres.filter((g) => GENRES.includes(g)),
    scenes: data.scenes.filter((s) => SCENES.includes(s)),
    moods: data.moods.filter((m) => MOODS.includes(m)),
    curve: data.curve,
    onlyViral: data.onlyViral,
    bangerBias: data.bangerBias,
    discoveryShare: Math.min(0.6, Math.max(0, data.discoveryShare)),
    length: Math.min(150, Math.max(10, data.length || 50)),
    loopShare: current?.loopShare ?? 0.15,
  };
}

// ---------- Entdecken: TikTok-Trends, Neuerscheinungen, Ähnliches ----------

export type DiscoverMode = 'tiktok' | 'new' | 'similar' | 'mixed';

export interface Taste {
  topArtists: string[];
  genres: string[];
  favorites: string[]; // "Titel – Künstler"
  vibe?: string; // optional: Absicht/Beschreibung eines Mixes
}

export interface DiscoverySuggestion {
  title: string;
  artist: string;
  why: string;
  kind: 'tiktok' | 'new' | 'similar';
}

const discoverSchema = {
  type: 'object',
  properties: {
    items: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          title: { type: 'string' },
          artist: { type: 'string', description: 'Hauptkünstler' },
          why: { type: 'string', description: 'Max. 8 Wörter, Deutsch, z. B. „Gerade viral auf TikTok“' },
          kind: { type: 'string', enum: ['tiktok', 'new', 'similar'] },
        },
        required: ['title', 'artist', 'why', 'kind'],
      },
    },
  },
  required: ['items'],
};

export async function discover(taste: Taste, mode: DiscoverMode, count = 30, now = new Date()) {
  const today = now.toISOString().slice(0, 10);
  const focus = {
    tiktok: 'Songs, die in den letzten 4–8 Wochen auf TikTok/Reels in Deutschland oder international viral gehen (Sounds, Trends, Edits, Gym-Edits).',
    new: 'Neuerscheinungen der letzten 6 Wochen (Singles und Alben), vor allem von den Lieblingskünstlern und ähnlichen Acts.',
    similar: 'Songs von Künstlern, die diesem Geschmack ähneln, die der Hörer aber noch nicht kennt – keine Lieblingskünstler.',
    mixed: 'Eine Mischung: etwa ein Drittel aktuelle TikTok/Reels-Trends, ein Drittel Neuerscheinungen der letzten Wochen, ein Drittel ähnliche Künstler.',
  }[mode];
  // Ohne Google-Suche: aus dem eigenen Musikwissen, ehrlich ohne „gerade erst erschienen“.
  const focusOffline = {
    tiktok: 'Songs, die auf TikTok/Reels viral gingen oder dort immer wieder trenden (Sounds, Edits, Gym-Edits) – möglichst die neuesten, die du sicher kennst.',
    new: 'Die neuesten Songs, die du sicher kennst, von den Lieblingskünstlern und ähnlichen Acts.',
    similar: focus,
    mixed: 'Eine Mischung: ein Drittel TikTok/Reels-Hits, ein Drittel neuere Songs der Lieblingskünstler und ähnlicher Acts, ein Drittel ähnliche Künstler, die der Hörer noch nicht kennt.',
  }[mode];
  const tasteText =
    `Lieblingskünstler: ${taste.topArtists.slice(0, 15).join(', ') || 'unbekannt'}\n` +
    `Lieblings-Genres: ${taste.genres.join(', ') || 'gemischt'}\n` +
    `Aktuelle Favoriten (nicht vorschlagen): ${taste.favorites.slice(0, 25).join('; ')}\n` +
    (taste.vibe ? `Gewünschter Vibe: ${taste.vibe}\n` : '') +
    `Gib ${count} Vorschläge.`;
  const rules =
    'Nenne nur echte, auf Spotify verfügbare Songs mit exaktem Titel und Hauptkünstler. Keine Songs aus der Favoritenliste. ' +
    'Passe die Auswahl an den Geschmack an – aber bring auch Überraschungen, nicht nur die offensichtlichsten Hits.';
  const { data, sources } = await generateJson<{ items: DiscoverySuggestion[] }>({
    system: 'Du bist ein Musik-Scout. Recherchiere mit der Google-Suche aktuelle Charts, TikTok-Trends und Neuerscheinungen. ' + rules,
    prompt: `Heute ist ${today}. Ziel: ${focus}\n` + tasteText,
    withoutSearch: {
      system: 'Du bist ein Musik-Scout mit enzyklopädischem Wissen (international und Deutschrap). ' + rules + ' Lieber ein bekannter Song, den es sicher gibt, als ein erfundener.',
      prompt: `Ziel: ${focusOffline}\n` + tasteText,
    },
    schema: discoverSchema,
    search: true,
    temperature: 0.9,
  });
  return { items: (data.items ?? []).slice(0, count), sources: sources.slice(0, 8) };
}

// ---------- Vibe-Check: passt ein Kandidat wirklich in diese Playlist? ----------

export interface VibeCandidate {
  title: string;
  artist: string;
}

const vibeSchema = {
  type: 'object',
  properties: {
    vibe: { type: 'string', description: 'Der Vibe der Playlist in max. 12 Wörtern, Deutsch' },
    items: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          i: { type: 'integer', description: 'Index des Kandidaten' },
          s: { type: 'integer', minimum: 0, maximum: 10, description: 'Passung 0–10' },
        },
        required: ['i', 's'],
      },
    },
  },
  required: ['vibe', 'items'],
};

/** Bewertet Kandidaten streng gegen den Vibe der Playlist (inkl. bereits aussortierter Beispiele). */
export async function vibeCheck(input: { name: string; sample: string[]; rejected: string[]; candidates: VibeCandidate[] }) {
  const list = input.candidates.map((c, i) => `${i}|${c.title}|${c.artist}`).join('\n');
  const { data } = await generateJson<{ vibe: string; items: { i: number; s: number }[] }>({
    system:
      'Du bist ein extrem genauer Playlist-Kurator mit enzyklopädischem Musikwissen (international und Deutschrap). ' +
      'Erfasse zuerst den Vibe der Playlist: Stimmung, Gefühl, Klangfarbe, Tempo, Textthemen, wofür man sie hört. ' +
      'Bewerte dann jeden Kandidaten, ob er sich nahtlos einfügt. Gleiches Genre oder gleicher Künstler reicht NICHT: ' +
      'eine sentimentale, melancholische Playlist verträgt keine Battle-Rap-, Angeber-, Party-, Hype- oder Gute-Laune-Songs, ' +
      'eine Gym-Playlist keine Balladen. 9–10 = könnte vom selben Kurator stammen, 7–8 = passt gut, 4–6 = nur Genre ähnlich, 0–3 = bricht den Vibe. ' +
      'Sei streng: lieber zu niedrig als zu hoch. Bewerte JEDEN Index.',
    prompt:
      `Playlist: „${input.name}“\n` +
      `Songs aus der Playlist (Titel – Künstler):\n${input.sample.join('\n')}\n\n` +
      (input.rejected.length
        ? `Diese Songs hat der Hörer für genau diese Playlist schon aussortiert – Songs in dieser Art ebenfalls niedrig bewerten:\n${input.rejected.join('\n')}\n\n`
        : '') +
      `Kandidaten (Index|Titel|Künstler):\n${list}`,
    schema: vibeSchema,
    temperature: 0.2,
  });
  const scores: Record<number, number> = {};
  for (const it of data.items ?? []) {
    if (Number.isInteger(it.i) && it.i >= 0 && it.i < input.candidates.length) scores[it.i] = Math.min(10, Math.max(0, Math.round(it.s)));
  }
  return { vibe: String(data.vibe ?? '').slice(0, 140), scores };
}
