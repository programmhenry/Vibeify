import { describe, expect, it } from 'vitest';
import { buildMix, mergeDiscoveries } from './mix.js';
import { dailySurprise, extendPlaylist, monthName, monthlyMix, refreshPlaylist, vibeFromTracks } from './auto.js';
import { bestVersion, findDuplicates, normalizeTitle, songKey, timeCapsules } from './cleanup.js';
import { classify, pulse } from './status.js';
import { repetitionPenalty } from './score.js';
import { presetById, presetForPlaylistName } from './presets.js';
import { seeded } from './random.js';
import type { EngineInput, PickedTrack, SongDna, Track } from './types.js';

const NOW = Date.parse('2026-12-08T12:00:00Z');
const DAY = 86_400_000;

function makeLibrary(n: number): { library: Track[]; dna: Record<string, SongDna> } {
  const library: Track[] = [];
  const dna: Record<string, SongDna> = {};
  for (let i = 0; i < n; i++) {
    const id = `t${i}`;
    library.push({
      id,
      uri: `spotify:track:${id}`,
      name: `Song ${i}`,
      artists: [{ id: `a${i % 120}`, name: `Artist ${i % 120}` }],
      album: { name: 'Album' },
      addedAt: new Date(NOW - (i % 1500) * DAY).toISOString(),
      durationMs: 180_000,
    });
    dna[id] = {
      energy: (i % 5) + 1,
      mood: i % 3 === 0 ? 'aggressive' : 'happy',
      genres: [i % 4 === 0 ? 'phonk' : i % 4 === 1 ? 'deutschrap' : i % 4 === 2 ? 'pop' : 'rnb'],
      scenes: i % 5 >= 3 ? ['gym', 'party'] : ['chill'],
      viral: (i % 7 === 0 ? 2 : i % 7 === 1 ? 1 : 0) as 0 | 1 | 2,
    };
  }
  return { library, dna };
}

function input(n = 2735, extra: Partial<EngineInput> = {}): EngineInput {
  const { library, dna } = makeLibrary(n);
  return {
    library,
    dna,
    signals: {
      topShort: library.slice(0, 50).map((t) => t.id),
      topMedium: library.slice(50, 100).map((t) => t.id),
      topLong: library.slice(100, 150).map((t) => t.id),
      recent: [],
    },
    feedback: { bangers: {}, nope: {} },
    history: {},
    now: NOW,
    ...extra,
  };
}

describe('Status', () => {
  it('teilt in Dauerschleife, Rotation und Vergessen', () => {
    const i = input(400);
    const s = classify(i.signals);
    expect(s('t0')).toBe('loop');
    expect(s('t60')).toBe('rotation');
    expect(s('t300')).toBe('forgotten');
    expect(pulse(i.library, i.signals)).toEqual({ loop: 50, rotation: 100, forgotten: 250, total: 400 });
  });
  it('zählt zweimal kürzlich Gehörtes als Dauerschleife', () => {
    const s = classify({ topShort: [], topMedium: [], topLong: [], recent: [{ id: 'x', playedAt: '' }, { id: 'x', playedAt: '' }] });
    expect(s('x')).toBe('loop');
  });
});

describe('buildMix', () => {
  const gym = presetById('gym')!.intent;

  it('nutzt die ganze Library, nicht nur die neuesten 1.000 Songs', () => {
    const i = input();
    const seen = new Set<string>();
    for (let k = 0; k < 40; k++) buildMix(i, gym, seeded(k)).forEach((p) => seen.add(p.track.id));
    const indices = [...seen].map((id) => Number(id.slice(1)));
    expect(Math.max(...indices)).toBeGreaterThan(1500);
  });

  it('hält die Länge, passt zur Absicht und respektiert die Dauerschleife-Quote', () => {
    const i = input();
    const mix = buildMix(i, gym, seeded(1));
    expect(mix).toHaveLength(gym.length);
    expect(mix.every((p) => i.dna[p.track.id].energy >= 3)).toBe(true);
    const loops = mix.filter((p) => p.status === 'loop').length;
    expect(loops).toBeLessThanOrEqual(Math.round(gym.length * gym.loopShare) + 1);
  });

  it('höchstens 2 Songs pro Künstler und keine gleichen Künstler direkt hintereinander', () => {
    const mix = buildMix(input(), gym, seeded(3));
    const count = new Map<string, number>();
    mix.forEach((p) => count.set(p.track.artists[0].id, (count.get(p.track.artists[0].id) ?? 0) + 1));
    expect(Math.max(...count.values())).toBeLessThanOrEqual(2);
    for (let k = 1; k < mix.length; k++) expect(mix[k].track.artists[0].id).not.toBe(mix[k - 1].track.artists[0].id);
  });

  it('ergibt bei jedem Mischen einen anderen Mix', () => {
    const i = input();
    const a = new Set(buildMix(i, gym, seeded(10)).map((p) => p.track.id));
    const b = buildMix(i, gym, seeded(11)).map((p) => p.track.id);
    const overlap = b.filter((id) => a.has(id)).length;
    expect(overlap).toBeLessThan(10);
  });

  it('kürzlich Vorgeschlagenes kommt deutlich seltener', () => {
    const i = input();
    const first = buildMix(i, gym, seeded(5));
    const history = Object.fromEntries(first.map((p) => [p.track.id, [NOW - DAY]]));
    let repeats = 0;
    for (let k = 0; k < 20; k++) repeats += buildMix({ ...i, history }, gym, seeded(100 + k)).filter((p) => history[p.track.id]).length;
    expect(repeats / 20).toBeLessThan(2);
    expect(repetitionPenalty('x', { x: [NOW - DAY] }, NOW)).toBeLessThan(0.3);
    expect(repetitionPenalty('x', { x: [NOW - 60 * DAY] }, NOW)).toBeGreaterThan(0.95);
  });

  it('„Nicht für mich“ fliegt praktisch raus, Flammen kommen öfter', () => {
    const i = input(600);
    const target = 't404'; // Energie 5, Gym, Phonk, Vergessen
    const count = (fb: EngineInput['feedback']) => {
      let n = 0;
      for (let k = 0; k < 200; k++) if (buildMix({ ...i, feedback: fb }, gym, seeded(k)).some((p) => p.track.id === target)) n++;
      return n;
    };
    const neutral = count({ bangers: {}, nope: {} });
    expect(neutral).toBeGreaterThan(5);
    expect(count({ bangers: {}, nope: { [target]: 1 } })).toBeLessThan(neutral / 4);
    expect(count({ bangers: { [target]: 1 }, nope: {} })).toBeGreaterThan(neutral * 1.4);
  });

  it('TikTok-Mix nimmt nur virale Songs', () => {
    const i = input();
    const mix = buildMix(i, presetById('tiktok')!.intent, seeded(2));
    expect(mix.length).toBeGreaterThan(10);
    expect(mix.every((p) => i.dna[p.track.id].viral === 2)).toBe(true);
  });
});

describe('Neue Songs einstreuen', () => {
  it('verteilt neue Songs über die ganze Playlist', () => {
    const mk = (id: string, source: 'library' | 'discovery'): PickedTrack => ({
      track: { id, uri: id, name: id, artists: [], album: { name: '' }, addedAt: '', durationMs: 0 },
      status: 'forgotten',
      score: 1,
      source,
    });
    const lib = Array.from({ length: 20 }, (_, k) => mk(`l${k}`, 'library'));
    const disc = Array.from({ length: 20 }, (_, k) => mk(`d${k}`, 'discovery'));
    const out = mergeDiscoveries(lib, disc, 40);
    expect(out).toHaveLength(40);
    expect(out.slice(0, 10).filter((p) => p.source === 'discovery').length).toBeGreaterThanOrEqual(4);
  });
});

describe('Automatische Playlists', () => {
  it('Tägliche Überraschung: nur Vergessenes, keine Wiederholung innerhalb einer Runde', () => {
    const i = input(600);
    let seen = new Set<string>();
    const all = new Set<string>();
    for (let day = 0; day < 10; day++) {
      const r = dailySurprise(i, seen, 30, seeded(day));
      expect(r.tracks).toHaveLength(30);
      for (const t of r.tracks) {
        expect(all.has(t.id)).toBe(false);
        all.add(t.id);
      }
      seen = r.seen;
    }
    expect([...all].every((id) => Number(id.slice(1)) >= 150)).toBe(true);
  });

  it('Monats-Playlist mischt Top-Banger, Vergessenes und Neues', () => {
    const i = input();
    const topShort = i.library.slice(0, 50);
    const disc: PickedTrack[] = Array.from({ length: 30 }, (_, k) => ({
      track: { id: `new${k}`, uri: `n${k}`, name: `Neu ${k}`, artists: [{ id: `na${k}`, name: 'X' }], album: { name: '' }, addedAt: '', durationMs: 0 },
      status: 'forgotten',
      score: 1,
      source: 'discovery',
    }));
    const { intent, tracks } = monthlyMix(i, topShort, disc, 40, seeded(4));
    expect(intent.name).toBe('Dezember ’26');
    expect(tracks).toHaveLength(40);
    // 25 % Favoriten (mind. 10), 30 % Vergessenes, Rest neu
    expect(tracks.filter((p) => p.reason === 'Oft gehört im letzten Monat')).toHaveLength(10);
    expect(tracks.filter((p) => p.source === 'discovery').length).toBe(18);
    expect(new Set(tracks.map((p) => p.track.id)).size).toBe(40);
    expect(monthName(new Date('2027-01-02'))).toBe('Januar ’27');
    // Findet die Suche wenig Neues, füllen vergessene Banger auf die volle Länge auf.
    const few = monthlyMix(i, topShort, disc.slice(0, 3), 60, seeded(5)).tracks;
    expect(few).toHaveLength(60);
    expect(few.filter((p) => p.source === 'discovery')).toHaveLength(3);
  });

  it('Auffrischen ersetzt Dauerschleife, behält Flammen und Länge', () => {
    const i = input();
    const current = i.library.slice(0, 28); // alles Dauerschleife
    const banger = current[3].id;
    const plan = refreshPlaylist({ ...i, feedback: { bangers: { [banger]: 1 }, nope: {} } }, current, presetById('gym')!.intent, seeded(9));
    expect(plan.keep.some((p) => p.track.id === banger)).toBe(true);
    expect(plan.keep.length + plan.add.length).toBe(28);
    expect(plan.removed.length).toBeGreaterThan(15);
    expect(plan.add.every((p) => !current.some((t) => t.id === p.track.id))).toBe(true);
  });
});

describe('Aufräumen', () => {
  it('erkennt Remaster und Feature-Varianten als Duplikat, Remixe nicht', () => {
    expect(normalizeTitle('Roller - 2011 Remaster')).toBe('roller');
    expect(normalizeTitle('Sprinter (feat. Central Cee)')).toBe('sprinter');
    expect(normalizeTitle('Rave (Radio Edit)')).toBe('rave');
    expect(normalizeTitle('Rave (Slowed Remix)')).not.toBe('rave');
    const base = { uri: '', artists: [{ id: 'a', name: 'Apache 207' }], album: { name: '' }, durationMs: 0 };
    const dups = findDuplicates([
      { ...base, id: '1', name: 'Roller', addedAt: '2020-01-01' },
      { ...base, id: '2', name: 'Roller - Remastered', addedAt: '2023-01-01' },
      { ...base, id: '3', name: 'Komet', addedAt: '2023-01-01' },
    ]);
    expect(dups).toHaveLength(1);
    expect(dups[0].keep.id).toBe('1'); // Regel: normale Version vor Remaster
  });

  it('fasst eigenständige Fassungen und gleichnamige Songs nicht zusammen', () => {
    for (const v of ['Roller (Acoustic Version)', 'Roller - Live Version', 'Roller (Sped Up Version)', 'Roller - VIP Edit', "Roller (Taylor's Version)"])
      expect(normalizeTitle(v)).not.toBe('roller');
    const base = { uri: '', artists: [{ id: 'a', name: 'Apache 207' }], album: { name: '' }, addedAt: '2023-01-01' };
    const dups = findDuplicates([
      { ...base, id: '1', name: 'Intro', durationMs: 95_000 },
      { ...base, id: '2', name: 'Intro', durationMs: 160_000 },
      { ...base, id: '3', name: '🔥', durationMs: 120_000 },
      { ...base, id: '4', name: '💯', durationMs: 120_000 },
      { ...base, id: '5', name: 'Komet', durationMs: 181_400 },
      { ...base, id: '6', name: 'Komet - Single Version', durationMs: 182_600 },
    ]);
    expect(dups.map((d) => d.tracks.map((t) => t.id).sort())).toEqual([['5', '6']]);
  });

  it('bildet Zeitkapseln pro Halbjahr', () => {
    const { library, dna } = makeLibrary(800);
    const caps = timeCapsules(library, dna);
    expect(caps.length).toBeGreaterThan(3);
    expect(caps[0].label).toMatch(/^(Sommer \d\d|Winter \d\d\/\d\d)$/);
    expect(caps.reduce((s, c) => s + c.tracks.length, 0)).toBeLessThanOrEqual(800);
  });

  it('erkennt Gym- und Running-Playlists am Namen', () => {
    expect(presetForPlaylistName('Gym')?.id).toBe('gym');
    expect(presetForPlaylistName('Running 2024')?.id).toBe('run');
    expect(presetForPlaylistName('Random')).toBeUndefined();
  });
});

describe('Playlist erweitern', () => {
  it('leitet den Vibe ab und ergänzt nur passende, neue Songs', () => {
    const inp = input(2735);
    // „sentimentale“ Playlist: ruhige, fröhliche R&B-/Pop-Songs
    const current = inp.library.filter((t) => inp.dna[t.id].energy <= 2 && inp.dna[t.id].mood === 'happy').slice(0, 40);
    const intent = vibeFromTracks('No Way Back', current, inp.dna);
    expect(intent.energy[1]).toBeLessThanOrEqual(2.5);
    expect(intent.moods).toEqual(['happy']);
    const add = extendPlaylist(inp, current, intent, 20, seeded(7));
    expect(add).toHaveLength(20);
    const have = new Set(current.map((t) => t.id));
    expect(add.every((p) => !have.has(p.track.id))).toBe(true);
    const fits = add.filter((p) => inp.dna[p.track.id].energy <= 3 && inp.dna[p.track.id].mood === 'happy').length;
    expect(fits).toBeGreaterThanOrEqual(16);
  });
});

describe('Duplikate nach Regel', () => {
  const mk = (id: string, album: string, o: Partial<Track> & { type?: string; albumArtist?: string } = {}): Track => ({
    id, uri: `spotify:track:${id}`, name: o.name ?? 'Rote Flaggen', artists: [{ id: 'b', name: 'Berq' }],
    album: { name: album, type: o.type ?? 'album', artist: o.albumArtist ?? 'Berq' }, addedAt: o.addedAt ?? '2025-01-01T00:00:00Z', durationMs: 200_000, explicit: o.explicit ?? false,
  });
  it('normale Version statt Winter-Sampler, auch wenn der Sampler später geliked wurde', () => {
    const orig = mk('o', 'Rote Flaggen', { type: 'single', addedAt: '2024-01-01T00:00:00Z' });
    const winter = mk('w', 'Winterhits 2025', { type: 'compilation', albumArtist: 'Various Artists', addedAt: '2025-12-01T00:00:00Z' });
    const gefuehle = mk('g', 'Wintergefühle 2024', { type: 'compilation', albumArtist: 'Various Artists' });
    expect(bestVersion([winter, gefuehle, orig]).id).toBe('o');
  });
  it('explizit vor zensiert', () => {
    expect(bestVersion([mk('c', 'Album'), mk('e', 'Album', { explicit: true })]).id).toBe('e');
  });
  it('songKey fasst Fassungen zusammen', () => {
    expect(songKey(mk('a', 'x', { name: 'Rote Flaggen (Sped Up)' }))).toBe(songKey(mk('b', 'x', { name: 'Rote Flaggen - Radio Edit' })));
  });
});
