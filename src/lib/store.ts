// Zentraler App-Zustand + Aktionen. Kleine eigene Implementierung (useSyncExternalStore).
import { useSyncExternalStore } from 'react';
import * as auth from './auth';
import * as db from './db';
import * as spotify from './spotify';
import * as ai from './ai';
import { makeCover } from './cover';
import { buildMix, mergeDiscoveries } from '../engine/mix';
import { dailySurprise, extendPlaylist, monthName, monthlyMix, refreshPlaylist, topGenres, vibeFromTracks, type RefreshPlan } from '../engine/auto';
import { pulse } from '../engine/status';
import { PRESETS, presetForPlaylistName } from '../engine/presets';
import type { EngineInput, Feedback, Intent, ListeningSignals, PickedTrack, SongDna, SuggestionHistory, Track } from '../engine/types';

export type DiscoverMode = 'tiktok' | 'new' | 'similar' | 'mixed';
export interface DiscoveryItem {
  track: Track;
  why: string;
  kind: 'tiktok' | 'new' | 'similar';
}
export interface Palette {
  bg: string;
  dot: string;
  ink: string;
}
export interface SavedMix {
  playlistId: string;
  url?: string;
  name: string;
  cover: string;
  palette: Palette;
  at: number;
  kind: 'mix' | 'daily' | 'monthly' | 'capsule';
}
export interface MixResult {
  key: string; // Preset-ID oder "custom"
  intent: Intent;
  picks: PickedTrack[];
  palette: Palette;
  cover: string;
  targetPlaylist?: { id: string; name: string }; // „Gym“ auffrischen
}
interface AutoState {
  dailyPlaylistId?: string;
  dailyDate?: string;
  monthly: Record<string, { id: string; url?: string }>;
  backups: Record<string, { uris: string[]; at: number; name: string }>;
  extensions?: Record<string, { before: string[]; added: number; at: number }>;
}

export interface State {
  phase: 'boot' | 'login' | 'loading' | 'ready';
  error?: string;
  me?: spotify.Me;
  progress: { label: string; done: number; total: number };
  library: Track[];
  dna: Record<string, SongDna>;
  signals: ListeningSignals;
  topShortTracks: Track[];
  topArtistNames: string[];
  feedback: Feedback;
  history: SuggestionHistory;
  dailySeen: string[];
  discoveries: Partial<Record<DiscoverMode, { at: number; items: DiscoveryItem[] }>>;
  dna_progress: { done: number; total: number; running: boolean; error?: string };
  syncing: boolean;
  auto: AutoState;
  saved: SavedMix[];
  playlists: spotify.PlaylistInfo[];
  toast?: { text: string; tone?: 'ok' | 'error'; href?: string };
  automation: { available: boolean; enabled: boolean; lastRun?: { at: number; ok: boolean; result: string } | null; loaded: boolean };
}

const emptySignals: ListeningSignals = { topShort: [], topMedium: [], topLong: [], recent: [] };

let state: State = {
  phase: 'boot',
  progress: { label: '', done: 0, total: 0 },
  library: [],
  dna: {},
  signals: emptySignals,
  topShortTracks: [],
  topArtistNames: [],
  feedback: { bangers: {}, nope: {} },
  history: {},
  dailySeen: [],
  discoveries: {},
  dna_progress: { done: 0, total: 0, running: false },
  syncing: false,
  auto: { monthly: {}, backups: {} },
  saved: [],
  playlists: [],
  automation: { available: false, enabled: false, loaded: false },
};

const listeners = new Set<() => void>();
function setState(patch: Partial<State> | ((s: State) => Partial<State>)) {
  state = { ...state, ...(typeof patch === 'function' ? patch(state) : patch) };
  listeners.forEach((l) => l());
}
export const getState = () => state;
export function useStore<T>(select: (s: State) => T): T {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => select(state),
  );
}

const persist = (key: keyof State | string, value: unknown) => db.set(key as string, value).catch(() => {});

let toastTimer: ReturnType<typeof setTimeout> | undefined;
export function toast(text: string, opts: { tone?: 'ok' | 'error'; href?: string } = {}) {
  setState({ toast: { text, ...opts } });
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => setState({ toast: undefined }), 5200);
}

export function engineInput(): EngineInput {
  const s = getState();
  return { library: s.library, dna: s.dna, signals: s.signals, feedback: s.feedback, history: s.history };
}

export const libraryPulse = () => pulse(state.library, state.signals);

// ---------- Start & Synchronisation ----------

export async function init() {
  try {
    await auth.completeLoginFromUrl();
  } catch (e) {
    setState({ phase: 'login', error: (e as Error).message });
    return;
  }
  if (!auth.loadTokens()) return setState({ phase: 'login' });

  const [library, dna, feedback, history, dailySeen, discoveries, autoState, saved, signals, topShortTracks, topArtistNames] = await Promise.all([
    db.get<Track[]>('library'),
    db.get<Record<string, SongDna>>('dna'),
    db.get<Feedback>('feedback'),
    db.get<SuggestionHistory>('history'),
    db.get<string[]>('dailySeen'),
    db.get<State['discoveries']>('discoveries'),
    db.get<AutoState>('auto'),
    db.get<SavedMix[]>('saved'),
    db.get<ListeningSignals>('signals'),
    db.get<Track[]>('topShortTracks'),
    db.get<string[]>('topArtistNames'),
  ]);
  setState({
    library: library ?? [],
    dna: dna ?? {},
    feedback: feedback ?? { bangers: {}, nope: {} },
    history: history ?? {},
    dailySeen: dailySeen ?? [],
    discoveries: discoveries ?? {},
    auto: autoState ?? { monthly: {}, backups: {} },
    saved: saved ?? [],
    signals: signals ?? emptySignals,
    topShortTracks: topShortTracks ?? [],
    topArtistNames: topArtistNames ?? [],
  });

  try {
    setState({ me: await spotify.getMe() });
    const grant = auth.takeServerGrant();
    if (grant) void registerAutomation(grant.refresh);
  } catch (e) {
    if (e instanceof spotify.SpotifyError && e.status === 401) {
      auth.logout();
      return setState({ phase: 'login', error: 'Bitte melde dich neu an.' });
    }
    if (e instanceof spotify.SpotifyError && e.status === 403) {
      return setState({ phase: 'login', error: 'Spotify lässt dieses Konto nicht zu. Ist es im Developer-Dashboard unter „User Management“ eingetragen?' });
    }
    return setState({ phase: 'login', error: (e as Error).message });
  }

  // Mit gespeicherter Library sofort loslegen, Abgleich läuft im Hintergrund.
  if (state.library.length) {
    setState({ phase: 'ready' });
    void sync();
  } else {
    setState({ phase: 'loading' });
    await sync();
    setState({ phase: 'ready' });
  }
}

let syncRun: Promise<void> | null = null;
export function sync(): Promise<void> {
  syncRun ??= (async () => {
    setState({ syncing: true });
    try {
      await syncLibrary();
      await syncSignals();
      // Automatik erst, wenn die Playlists sicher geladen sind (sonst würde sie in gelöschte Playlists schreiben).
      // Erst den Stand der Server-Automatik holen, damit der Browser nichts doppelt erledigt.
      void Promise.all([enrichDna(), loadPlaylists(), pullAutomation()]).then(([, ok]) => {
        if (ok) return runAutomations();
      });
    } catch (e) {
      toast(`Abgleich fehlgeschlagen: ${(e as Error).message}`, { tone: 'error' });
    } finally {
      setState({ syncing: false });
      syncRun = null;
    }
  })();
  return syncRun;
}

async function syncLibrary() {
  const known = new Map(state.library.map((t) => [t.id, t]));
  const first = await spotify.likedPage(0);
  const total = first.total;
  setState({ progress: { label: 'Lieblingssongs laden', done: first.tracks.length, total } });

  // Schneller Weg: nur neue Likes oben holen, solange die Gesamtzahl zusammenpasst.
  if (known.size) {
    const fresh: Track[] = [];
    let page = first.tracks;
    let offset = 0;
    while (page.length) {
      const stop = page.findIndex((t) => known.has(t.id));
      fresh.push(...(stop === -1 ? page : page.slice(0, stop)));
      if (stop !== -1 || offset + 50 >= total) break;
      offset += 50;
      page = (await spotify.likedPage(offset)).tracks;
    }
    if (known.size + fresh.length === total) {
      if (fresh.length) {
        const library = [...fresh, ...state.library];
        setState({ library });
        await persist('library', library);
      }
      return;
    }
  }

  // Vollständig laden – mit echtem Fortschritt.
  const pages: Track[][] = [first.tracks];
  const offsets: number[] = [];
  for (let o = 50; o < total; o += 50) offsets.push(o);
  let done = first.tracks.length;
  let cursor = 0;
  const worker = async () => {
    while (cursor < offsets.length) {
      const idx = cursor++;
      const { tracks } = await spotify.likedPage(offsets[idx]);
      pages[idx + 1] = tracks;
      done += tracks.length;
      setState({ progress: { label: 'Lieblingssongs laden', done, total } });
    }
  };
  await Promise.all([worker(), worker(), worker(), worker()]);
  // Doppelte entfernen (Likes können sich während des Ladens verschieben) und Vollständigkeit prüfen,
  // damit Aufräumen und Automatik nie auf einer lückenhaften Library arbeiten.
  const seen = new Set<string>();
  const library = pages.flat().filter((t) => !seen.has(t.id) && seen.add(t.id));
  if (library.length < total - 5) throw new Error(`Nur ${library.length} von ${total} Likes geladen, bitte später erneut versuchen.`);
  setState({ library });
  await persist('library', library);
}

async function syncSignals() {
  setState({ progress: { label: 'Hörverhalten analysieren', done: 0, total: 4 } });
  const [short, medium, long, recent, artists] = await Promise.all([
    spotify.topTracks('short_term'),
    spotify.topTracks('medium_term'),
    spotify.topTracks('long_term'),
    spotify.recentlyPlayed().catch(() => []),
    spotify.topArtists('medium_term').catch(() => []),
  ]);
  // Wiedergaben sammeln sich über die Zeit (Spotify liefert immer nur die letzten 50).
  const old = state.signals.recent;
  const seen = new Set(old.map((r) => r.id + r.playedAt));
  const cutoff = Date.now() - 45 * 86_400_000;
  const merged = [...recent.map((r) => ({ id: r.track.id, playedAt: r.playedAt })).filter((r) => !seen.has(r.id + r.playedAt)), ...old].filter(
    (r) => Date.parse(r.playedAt) > cutoff,
  );
  const signals: ListeningSignals = {
    topShort: short.map((t) => t.id),
    topMedium: medium.map((t) => t.id),
    topLong: long.map((t) => t.id),
    recent: merged,
  };
  setState({ signals, topShortTracks: short, topArtistNames: artists.map((a) => a.name) });
  await Promise.all([persist('signals', signals), persist('topShortTracks', short), persist('topArtistNames', artists.map((a) => a.name))]);
}

/** Song-DNA für alle Songs ohne DNA (auch Top-Songs, die nicht geliked sind), in Paketen. */
async function enrichDna() {
  const s = getState();
  const all = new Map<string, Track>();
  for (const t of [...s.library, ...s.topShortTracks]) all.set(t.id, t);
  const missing = [...all.values()].filter((t) => !s.dna[t.id]);
  if (!missing.length) return;
  const total = Object.keys(s.dna).length + missing.length;
  setState({ dna_progress: { done: total - missing.length, total, running: true } });
  const batches: Track[][] = [];
  for (let i = 0; i < missing.length; i += 120) batches.push(missing.slice(i, i + 120));
  let cursor = 0;
  let failures = 0;
  const worker = async () => {
    while (cursor < batches.length) {
      const batch = batches[cursor++];
      try {
        const dna = await ai.classify(batch);
        const merged = { ...getState().dna, ...dna };
        setState((st) => ({ dna: merged, dna_progress: { ...st.dna_progress, done: Object.keys(merged).length } }));
        await persist('dna', merged);
      } catch (e) {
        failures++;
        setState((st) => ({ dna_progress: { ...st.dna_progress, error: (e as Error).message } }));
        if (failures > 3) return;
      }
    }
  };
  await Promise.all([worker(), worker(), worker()]);
  setState((st) => ({ dna_progress: { ...st.dna_progress, running: false } }));
}

export async function loadPlaylists(): Promise<boolean> {
  try {
    setState({ playlists: await spotify.myPlaylists() });
    return true;
  } catch {
    return false; // nicht kritisch, aber Automatik setzt dann aus
  }
}

export async function logout() {
  auth.logout();
  await db.clearAll(['auto', 'feedback', 'history', 'removedLikes']); // Backups und Feedback überleben das Abmelden
  window.location.href = '/';
}

// ---------- Feedback & Verlauf ----------

export function toggleBanger(id: string) {
  const fb = getState().feedback;
  const bangers = { ...fb.bangers };
  const nope = { ...fb.nope };
  if (bangers[id]) delete bangers[id];
  else {
    bangers[id] = Date.now();
    delete nope[id];
  }
  const feedback = { bangers, nope };
  setState({ feedback });
  void persist('feedback', feedback);
}

export function markNope(id: string, value = true) {
  const fb = getState().feedback;
  const nope = { ...fb.nope };
  const bangers = { ...fb.bangers };
  if (value) {
    nope[id] = Date.now();
    delete bangers[id];
  } else delete nope[id];
  const feedback = { bangers, nope };
  setState({ feedback });
  void persist('feedback', feedback);
}

export function recordSuggested(ids: string[]) {
  const now = Date.now();
  const history = { ...getState().history };
  for (const id of ids) history[id] = [...(history[id] ?? []).filter((t) => now - t < 120 * 86_400_000), now].slice(-6);
  setState({ history });
  void persist('history', history);
}

// ---------- Entdecken ----------

export function taste(vibe?: string): ai.Taste {
  const s = getState();
  const favIds = s.topShortTracks.map((t) => t.id);
  return {
    topArtists: s.topArtistNames,
    genres: topGenres([...favIds, ...Object.keys(s.feedback.bangers)], s.dna, 5),
    favorites: s.topShortTracks.slice(0, 25).map((t) => `${t.name} – ${t.artists[0]?.name}`),
    vibe,
  };
}

const discoveryRuns: Partial<Record<DiscoverMode, Promise<DiscoveryItem[]>>> = {};

/** Neue Songs von Gemini (mit Google-Suche), über die Spotify-Suche aufgelöst. 3 Tage gecacht. */
export function discoveries(mode: DiscoverMode, force = false, vibe?: string, tasteOverride?: ai.Taste): Promise<DiscoveryItem[]> {
  const cached = getState().discoveries[mode];
  if (!force && !vibe && cached && Date.now() - cached.at < 3 * 86_400_000 && cached.items.length) return Promise.resolve(cached.items);
  const key = vibe ? undefined : mode;
  if (key && discoveryRuns[key]) return discoveryRuns[key]!;
  const run = (async () => {
    const { items } = await ai.discoverSongs(tasteOverride ?? taste(vibe), mode, 30);
    const liked = new Set(getState().library.map((t) => t.id));
    const nope = getState().feedback.nope;
    const out: DiscoveryItem[] = [];
    const seen = new Set<string>();
    let cursor = 0;
    const worker = async () => {
      while (cursor < items.length) {
        const s = items[cursor++];
        try {
          const t = await spotify.findTrack(s.title, s.artist);
          if (t && !liked.has(t.id) && !nope[t.id] && !seen.has(t.id)) {
            seen.add(t.id);
            out.push({ track: { ...t, addedAt: new Date().toISOString() }, why: s.why, kind: s.kind });
          }
        } catch {
          /* einzelne Treffer dürfen fehlen */
        }
      }
    };
    await Promise.all([worker(), worker(), worker()]);
    if (key) {
      const discoveriesState = { ...getState().discoveries, [key]: { at: Date.now(), items: out } };
      setState({ discoveries: discoveriesState });
      void persist('discoveries', discoveriesState);
    }
    return out;
  })().finally(() => {
    if (key) delete discoveryRuns[key];
  });
  if (key) discoveryRuns[key] = run;
  return run;
}

function asPicks(items: DiscoveryItem[]): PickedTrack[] {
  return items.map((d) => ({ track: d.track, status: 'forgotten', score: 1, source: 'discovery', reason: d.why }));
}

// ---------- Mixe ----------

export async function generateMix(opts: {
  presetId?: string;
  intent?: Intent;
  exclude?: Set<string>;
  ignoreHistory?: boolean;
  targetPlaylist?: MixResult['targetPlaylist'];
}): Promise<MixResult> {
  const preset = opts.presetId ? PRESETS.find((p) => p.id === opts.presetId) : undefined;
  const intent = opts.intent ?? preset?.intent;
  if (!intent) throw new Error('Unbekannter Mix');
  const input = opts.ignoreHistory ? { ...engineInput(), history: {} } : engineInput();
  const library = buildMix(input, intent, undefined, opts.exclude);
  let picks = library;
  if (intent.discoveryShare > 0) {
    const mode: DiscoverMode = intent.onlyViral ? 'tiktok' : 'mixed';
    const custom = preset ? undefined : `${intent.name}: ${intent.description}`;
    // Gemini-Suche kann dauern: nach 25 s ohne Entdeckungen weiter, die Suche füllt dann im Hintergrund den Cache.
    const timeout = new Promise<[]>((resolve) => setTimeout(() => resolve([]), 25_000));
    const found = await Promise.race([discoveries(mode, false, custom).catch(() => [] as []), timeout]);
    const need = intent.length - library.length;
    const disc = asPicks(found.filter((d) => !opts.exclude?.has(d.track.id))).sort(() => Math.random() - 0.5).slice(0, need);
    picks = mergeDiscoveries(library, disc, intent.length);
  }
  return {
    key: preset?.id ?? 'custom',
    intent,
    picks,
    palette: preset?.palette ?? paletteFor(intent.name),
    cover: preset?.cover ?? intent.name,
    targetPlaylist: opts.targetPlaylist,
  };
}

const PALETTES: Palette[] = [
  { bg: '#3D5AFE', dot: '#7C8CFF', ink: '#FFFFFF' },
  { bg: '#FF5A36', dot: '#FF8A6B', ink: '#FFFFFF' },
  { bg: '#E8336D', dot: '#FF6E9B', ink: '#FFFFFF' },
  { bg: '#1FA971', dot: '#4FD39B', ink: '#FFFFFF' },
  { bg: '#FFC73A', dot: '#FFDD80', ink: '#3A2A00' },
  { bg: '#141414', dot: '#2C2C2E', ink: '#D7FF3A' },
  { bg: '#6E3AFF', dot: '#9A78FF', ink: '#FFFFFF' },
];
export function paletteFor(name: string): Palette {
  let h = 0;
  for (const c of name) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  return PALETTES[h % PALETTES.length];
}

export async function customIntent(prompt: string, current?: Intent) {
  return ai.intentFromPrompt(prompt, current);
}

/** Speichert einen Mix als neue Spotify-Playlist (mit Cover) oder ersetzt eine bestehende. */
export async function saveMix(
  mix: MixResult,
  kind: SavedMix['kind'] = 'mix',
  onCreated?: (created: { id: string; url: string }) => Promise<void> | void,
): Promise<SavedMix> {
  const uris = mix.picks.map((p) => p.track.uri);
  if (!uris.length) throw new Error('Der Mix ist leer.');
  let id: string;
  let url: string | undefined;
  let name = mix.intent.name;
  if (mix.targetPlaylist) {
    id = mix.targetPlaylist.id;
    name = mix.targetPlaylist.name;
    await backupPlaylist(id, name);
    await spotify.replaceItems(id, uris);
    url = `https://open.spotify.com/playlist/${id}`;
  } else {
    const created = await spotify.createPlaylist(mix.intent.name, `${mix.intent.description} · Vibeify`);
    id = created.id;
    url = created.url;
    await onCreated?.(created); // sofort merken, damit ein späterer Fehler keine doppelten Playlists erzeugt
    await spotify.replaceItems(id, uris);
    try {
      await spotify.uploadCover(id, await makeCover(mix.cover, mix.palette));
    } catch {
      /* Cover ist Bonus */
    }
  }
  recordSuggested(mix.picks.filter((p) => p.source === 'library').map((p) => p.track.id));
  const saved: SavedMix = { playlistId: id, url, name, cover: mix.cover, palette: mix.palette, at: Date.now(), kind };
  const list = [saved, ...getState().saved.filter((s) => s.playlistId !== id)].slice(0, 60);
  setState({ saved: list });
  void persist('saved', list);
  void loadPlaylists();
  return saved;
}

/**
 * Sichert den Inhalt vor dem Überschreiben. Die älteste Sicherung (= das Original) bleibt erhalten,
 * bis sie wiederhergestellt wird. Playlists mit lokalen Dateien oder Podcasts werden nie überschrieben,
 * weil Spotify diese Einträge nicht zurückschreiben kann.
 */
async function backupPlaylist(id: string, name: string) {
  const { uris, unsupported } = await spotify.playlistSnapshot(id);
  if (unsupported) throw new Error(`„${name}“ enthält ${unsupported} lokale Dateien oder Podcasts. Vibeify lässt die Playlist deshalb unverändert.`);
  if (getState().auto.backups[id] || !uris.length) return;
  const auto = { ...getState().auto, backups: { ...getState().auto.backups, [id]: { uris, at: Date.now(), name } } };
  setState({ auto });
  await persist('auto', auto);
}

export async function undoRefresh(playlistId: string) {
  const backup = getState().auto.backups[playlistId];
  if (!backup) return;
  await spotify.replaceItems(playlistId, backup.uris);
  const backups = { ...getState().auto.backups };
  delete backups[playlistId];
  const auto = { ...getState().auto, backups };
  setState({ auto });
  await persist('auto', auto);
  toast(`„${backup.name}“ ist wieder wie vorher.`);
}

// ---------- Playlists auffrischen ----------

export interface PlaylistHealth {
  playlist: spotify.PlaylistInfo;
  tracks: Track[];
  loopShare: number;
}

export async function playlistHealth(p: spotify.PlaylistInfo): Promise<PlaylistHealth> {
  const tracks = await spotify.playlistTracks(p.id);
  const s = getState();
  const short = new Set(s.signals.topShort);
  const plays = new Map<string, number>();
  for (const r of s.signals.recent) plays.set(r.id, (plays.get(r.id) ?? 0) + 1);
  const loops = tracks.filter((t) => short.has(t.id) || (plays.get(t.id) ?? 0) >= 2).length;
  return { playlist: p, tracks, loopShare: tracks.length ? loops / tracks.length : 0 };
}

export function planRefresh(h: PlaylistHealth): { plan: RefreshPlan; intent: Intent } {
  const preset = presetForPlaylistName(h.playlist.name);
  const intent: Intent = preset?.intent ?? {
    name: h.playlist.name,
    description: '',
    energy: [1, 5],
    genres: topGenres(h.tracks.map((t) => t.id), getState().dna, 3),
    scenes: [],
    moods: [],
    loopShare: 0.15,
    discoveryShare: 0,
    length: h.tracks.length,
    curve: 'flat',
  };
  return { plan: refreshPlaylist(engineInput(), h.tracks, { ...intent, length: h.tracks.length }), intent };
}

export async function applyRefresh(h: PlaylistHealth, plan: RefreshPlan) {
  const picks = [...plan.keep, ...plan.add];
  const mix: MixResult = {
    key: 'refresh',
    intent: { ...(presetForPlaylistName(h.playlist.name)?.intent ?? PRESETS[0].intent), name: h.playlist.name },
    picks: picks.sort(() => Math.random() - 0.5),
    palette: paletteFor(h.playlist.name),
    cover: h.playlist.name,
    targetPlaylist: { id: h.playlist.id, name: h.playlist.name },
  };
  await saveMix(mix);
  toast(`„${h.playlist.name}“ ist aufgefrischt: ${plan.add.length} neue Songs.`, { href: `https://open.spotify.com/playlist/${h.playlist.id}` });
}

// ---------- Automatik: Tägliche Überraschung & Monats-Playlist ----------

const today = () => new Date().toLocaleDateString('sv-SE'); // lokales Datum JJJJ-MM-TT
const monthKey = (d = new Date()) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;

export function dailyPreview(): Track[] {
  const s = getState();
  return dailySurprise(engineInput(), new Set(s.dailySeen), 30).tracks;
}

let automating = false;
export async function runAutomations() {
  if (automating || getState().library.length < 50) return;
  automating = true;
  try {
    await ensureDaily();
    await ensureMonthly();
  } catch (e) {
    console.warn('Automatik', e);
  } finally {
    automating = false;
  }
}

export async function ensureDaily(force = false) {
  const s = getState();
  if (!force && s.auto.dailyDate === today() && s.auto.dailyPlaylistId) return;
  const { tracks, seen } = dailySurprise(engineInput(), new Set(s.dailySeen), 30);
  let id = s.auto.dailyPlaylistId;
  const palette = { bg: '#3D5AFE', dot: '#7C8CFF', ink: '#FFFFFF' };
  const exists = id && getState().playlists.some((p) => p.id === id);
  if (!id || !exists) id = findOwnVibeifyPlaylist('Tägliche Überraschung');
  if (!id) {
    const created = await spotify.createPlaylist('Tägliche Überraschung', '30 fast vergessene Lieblingssongs, jeden Tag neu. · Vibeify');
    id = created.id;
    const auto = { ...getState().auto, dailyPlaylistId: id };
    setState({ auto });
    await persist('auto', auto);
    await spotify.uploadCover(id, await makeCover('Tägliche Überraschung', palette)).catch(() => {});
  }
  await spotify.replaceItems(id!, tracks.map((t) => t.uri));
  await spotify.updateDetails(id!, { description: `30 fast vergessene Lieblingssongs, neu am ${new Date().toLocaleDateString('de-DE')}. · Vibeify` }).catch(() => {});
  const auto = { ...getState().auto, dailyPlaylistId: id, dailyDate: today() };
  const dailySeen = [...seen];
  setState({ auto, dailySeen });
  recordSuggested(tracks.map((t) => t.id));
  await Promise.all([persist('auto', auto), persist('dailySeen', dailySeen)]);
}

export async function ensureMonthly(force = false) {
  const s = getState();
  const key = monthKey();
  if (!force && s.auto.monthly[key]) return;
  if (!s.topShortTracks.length) return;
  const found = await discoveries('mixed').catch(() => []);
  const { intent, tracks } = monthlyMix(engineInput(), s.topShortTracks, asPicks(found), 40);
  const palette = paletteFor(intent.name);
  const mix: MixResult = { key: 'monthly', intent, picks: tracks, palette, cover: intent.name };
  // Bestehende Monats-Playlist (auch von einem anderen Gerät) ersetzen statt eine zweite anzulegen.
  const existing = s.auto.monthly[key]?.id ?? findOwnVibeifyPlaylist(intent.name);
  if (existing && getState().playlists.some((p) => p.id === existing)) mix.targetPlaylist = { id: existing, name: intent.name };
  const remember = async (created: { id: string; url?: string }) => {
    const auto = { ...getState().auto, monthly: { ...getState().auto.monthly, [key]: { id: created.id, url: created.url } } };
    setState({ auto });
    await persist('auto', auto);
  };
  const saved = await saveMix(mix, 'monthly', remember);
  await remember({ id: saved.playlistId, url: saved.url });
  toast(`${intent.name} ist da: deine neue Monats-Playlist.`, { href: saved.url });
}

/** Eigene, von Vibeify angelegte Playlist mit diesem Namen (z. B. nach Gerätewechsel). */
function findOwnVibeifyPlaylist(name: string): string | undefined {
  const s = getState();
  return s.playlists.find((p) => p.ownerId === s.me?.id && p.name === name && p.description?.includes('Vibeify'))?.id;
}

export const currentMonthName = () => monthName(new Date());
export const currentMonthPlaylist = () => getState().auto.monthly[monthKey()];

// ---------- Aufräumen ----------

/** Entfernt Songs aus den Likes (Spotify) und aus der lokalen Library. */
export async function unlike(tracks: Track[]) {
  if (!tracks.length) return;
  // Protokoll für den Notfall: welche Likes wann entfernt wurden (inkl. ursprünglichem Datum).
  const log = (await db.get<{ uri: string; name: string; addedAt: string; removedAt: string }[]>('removedLikes')) ?? [];
  const removedAt = new Date().toISOString();
  await db.set('removedLikes', [...tracks.map((t) => ({ uri: t.uri, name: `${t.name} – ${t.artists.map((a) => a.name).join(', ')}`, addedAt: t.addedAt, removedAt })), ...log].slice(0, 5000));
  await spotify.removeFromLibrary(tracks.map((t) => t.uri));
  const ids = new Set(tracks.map((t) => t.id));
  const library = getState().library.filter((t) => !ids.has(t.id));
  setState({ library });
  await persist('library', library);
}

/** Fügt Songs zu den Likes hinzu (z. B. Treffer aus „Entdecken“ oder Ersatz für nicht mehr verfügbare). */
export async function like(tracks: Track[]) {
  if (!tracks.length) return;
  await spotify.saveToLibrary(tracks.map((t) => t.uri));
  const known = new Set(getState().library.map((t) => t.id));
  const now = new Date().toISOString();
  const library = [...tracks.filter((t) => !known.has(t.id)).map((t) => ({ ...t, addedAt: now })), ...getState().library];
  setState({ library });
  await persist('library', library);
}

/** Speichert eine Zeitkapsel als Playlist (in Like-Reihenfolge). */
export async function saveCapsule(label: string, tracks: Track[]) {
  const palette = paletteFor(label);
  const sorted = [...tracks].sort((a, b) => Date.parse(a.addedAt) - Date.parse(b.addedAt));
  const mix: MixResult = {
    key: 'capsule',
    intent: { ...PRESETS[0].intent, name: `Zeitkapsel ${label}`, description: `Alles, was du im ${label} geliked hast.` },
    picks: sorted.map((t) => ({ track: t, status: 'forgotten', score: 1, source: 'library' })),
    palette,
    cover: label,
  };
  return saveMix(mix, 'capsule');
}

// ---------- Playlist erweitern (anhängen statt ersetzen) ----------

/** Song-DNA für Playlist-Songs nachholen, die nicht in den Likes sind. */
async function ensureDna(tracks: Track[]) {
  const missing = tracks.filter((t) => !getState().dna[t.id]).slice(0, 240);
  for (let i = 0; i < missing.length; i += 120) {
    try {
      const dna = { ...getState().dna, ...(await ai.classify(missing.slice(i, i + 120))) };
      setState({ dna });
      await persist('dna', dna);
    } catch {
      break; // ohne DNA geht es trotzdem, nur ungenauer
    }
  }
}

export interface ExtendPlan {
  intent: Intent;
  add: PickedTrack[];
}

/** Schlägt `count` neue Songs im Vibe der Playlist vor: ~60 % aus den Likes, ~40 % neu entdeckt. */
export async function planExtend(h: PlaylistHealth, count = 20): Promise<ExtendPlan> {
  await ensureDna(h.tracks);
  const intent = vibeFromTracks(h.playlist.name, h.tracks, getState().dna);

  const inPlaylist = new Set(h.tracks.map((t) => t.id));
  const artistCounts = new Map<string, number>();
  for (const t of h.tracks) if (t.artists[0]) artistCounts.set(t.artists[0].name, (artistCounts.get(t.artists[0].name) ?? 0) + 1);
  const topArtists = [...artistCounts.entries()].sort((a, b) => b[1] - a[1]).slice(0, 15).map(([n]) => n);
  const [lo, hi] = intent.energy;
  const vibe = `Erweitere „${h.playlist.name}“ im exakt gleichen Vibe: Stimmung ${intent.moods.join('/') || 'gemischt'}, Energie ${Math.round(lo)}–${Math.round(hi)} von 5, Genres ${intent.genres.join(', ') || 'gemischt'}. Keine Songs, die schon drin sind.`;
  const playlistTaste: ai.Taste = {
    topArtists,
    genres: intent.genres,
    favorites: [...h.tracks].sort(() => Math.random() - 0.5).slice(0, 30).map((t) => `${t.name} – ${t.artists[0]?.name ?? ''}`),
    vibe,
  };
  const timeout = new Promise<[]>((resolve) => setTimeout(() => resolve([]), 30_000));
  const found = await Promise.race([discoveries('similar', true, vibe, playlistTaste).catch(() => [] as []), timeout]);
  const disc = asPicks(found.filter((d) => !inPlaylist.has(d.track.id)))
    .sort(() => Math.random() - 0.5)
    .slice(0, Math.round(count * intent.discoveryShare));
  // Findet die Suche wenig, füllen passende Likes den Rest auf.
  const lib = extendPlaylist(engineInput(), h.tracks, intent, count - disc.length);
  return { intent, add: mergeDiscoveries(lib, disc, count) };
}

/** Hängt die Vorschläge an. Die vorherige Version wird gemerkt, damit „Rückgängig“ geht. */
export async function applyExtend(h: PlaylistHealth, add: PickedTrack[]) {
  const uris = add.map((p) => p.track.uri);
  if (!uris.length) throw new Error('Keine Songs ausgewählt.');
  const { uris: before, unsupported } = await spotify.playlistSnapshot(h.playlist.id);
  await spotify.appendItems(h.playlist.id, uris);
  if (!unsupported) {
    const extensions = { ...(getState().auto.extensions ?? {}), [h.playlist.id]: { before, added: uris.length, at: Date.now() } };
    const auto = { ...getState().auto, extensions };
    setState({ auto });
    await persist('auto', auto);
  }
  recordSuggested(add.filter((p) => p.source === 'library').map((p) => p.track.id));
  void loadPlaylists();
  toast(`„${h.playlist.name}“ hat ${uris.length} neue Songs.`, { href: `https://open.spotify.com/playlist/${h.playlist.id}` });
}

export async function undoExtend(playlistId: string) {
  const ext = getState().auto.extensions?.[playlistId];
  if (!ext) return;
  await spotify.replaceItems(playlistId, ext.before);
  const extensions = { ...(getState().auto.extensions ?? {}) };
  delete extensions[playlistId];
  const auto = { ...getState().auto, extensions };
  setState({ auto });
  await persist('auto', auto);
  void loadPlaylists();
}

// ---------- Hintergrund-Automatik (Vercel Cron + Upstash Redis) ----------

async function autoApi<T>(method: 'GET' | 'POST' | 'DELETE', path: string, payload?: unknown): Promise<T> {
  const res = await fetch(`/api/auto/${path}`, {
    method,
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${await auth.accessToken()}` },
    body: payload === undefined ? undefined : JSON.stringify(payload),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `Automatik-Fehler ${res.status}`);
  return data as T;
}

interface ServerAutoState {
  available: boolean;
  enabled: boolean;
  lastRun?: State['automation']['lastRun'];
  state?: { history?: SuggestionHistory; dailySeen?: string[]; auto?: { dailyPlaylistId?: string; dailyDate?: string; monthly?: AutoState['monthly'] } };
}

/** Holt den Stand der Server-Automatik und übernimmt, was sie inzwischen erledigt hat. */
export async function pullAutomation() {
  try {
    const r = await autoApi<ServerAutoState>('GET', 'state');
    setState({ automation: { available: r.available, enabled: r.enabled, lastRun: r.lastRun, loaded: true } });
    const remote = r.state;
    if (!r.enabled || !remote) return;
    const s = getState();
    const history = { ...s.history };
    for (const [id, times] of Object.entries(remote.history ?? {})) history[id] = [...new Set([...(history[id] ?? []), ...times])].sort().slice(-6);
    const ra = remote.auto ?? {};
    const serverNewer = (ra.dailyDate ?? '') > (s.auto.dailyDate ?? '');
    const auto: AutoState = {
      ...s.auto,
      ...(serverNewer ? { dailyDate: ra.dailyDate, dailyPlaylistId: ra.dailyPlaylistId ?? s.auto.dailyPlaylistId } : {}),
      monthly: { ...(ra.monthly ?? {}), ...s.auto.monthly },
    };
    const dailySeen = serverNewer && remote.dailySeen ? remote.dailySeen : s.dailySeen;
    setState({ history, auto, dailySeen });
    await Promise.all([persist('history', history), persist('auto', auto), persist('dailySeen', dailySeen)]);
  } catch {
    setState({ automation: { ...getState().automation, loaded: true } });
  }
}

/** Startet die zweite Spotify-Freigabe nur für den Server (eigene Token-Kette). */
export const enableAutomation = () => auth.startLogin('server');

async function registerAutomation(refresh: string) {
  try {
    await autoApi('POST', 'register', { refresh, clientId: auth.clientId() });
    setState({ automation: { ...getState().automation, available: true, enabled: true } });
    await pushAutomation();
    toast('Automatik ist an: Vibeify erneuert deine Playlists jetzt auch, wenn die App zu ist.');
  } catch (e) {
    toast(`Automatik konnte nicht eingeschaltet werden: ${(e as Error).message}`, { tone: 'error' });
  }
}

export async function disableAutomation() {
  await autoApi('DELETE', 'register');
  setState({ automation: { ...getState().automation, enabled: false } });
  toast('Automatik ist aus. Playlists werden nur noch beim Öffnen erneuert.');
}

/** Schickt DNA, Feedback und Verlauf an den Server, damit der nächtliche Lauf dieselben Daten nutzt. */
async function pushAutomation() {
  const s = getState();
  if (!s.automation.enabled) return;
  await autoApi('POST', 'state', {
    dna: s.dna,
    feedback: s.feedback,
    history: s.history,
    dailySeen: s.dailySeen,
    auto: { dailyDate: s.auto.dailyDate, dailyPlaylistId: s.auto.dailyPlaylistId, monthly: s.auto.monthly },
  }).catch(() => {});
}

// Änderungen an diesen Daten gesammelt (alle 10 s höchstens einmal) hochladen.
let pushTimer: ReturnType<typeof setTimeout> | undefined;
let lastPushed: unknown[] = [];
listeners.add(() => {
  const s = getState();
  if (!s.automation.enabled) return;
  const watched = [s.dna, s.feedback, s.history, s.dailySeen, s.auto];
  if (watched.every((v, i) => v === lastPushed[i])) return;
  lastPushed = watched;
  clearTimeout(pushTimer);
  pushTimer = setTimeout(() => void pushAutomation(), 10_000);
});
