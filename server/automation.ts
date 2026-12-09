// Läuft per Vercel Cron einmal am Tag: Tägliche Überraschung erneuern, am Monatsanfang die Monats-Playlist bauen.
import { DAILY_LENGTH, MONTHLY_LENGTH } from '../src/engine/presets.js';
import * as spotify from '../src/lib/spotify.js';
import { scoutTrends } from '../src/lib/trends.js';
import { dailySurprise, monthlyMix, monthName } from '../src/engine/auto.js';
import { composeCore, coreById, coreDue } from '../src/engine/core.js';
import { songKey } from '../src/engine/cleanup.js';
import { coreCandidates } from '../src/lib/corebuild.js';
import type { EngineInput, Feedback, PickedTrack, SongDna, SuggestionHistory, Track } from '../src/engine/types.js';
import { discover, vibeCheck } from './ai.js';
import { getJson, keys, kv, setJson } from './kv.js';

export interface AutoUser {
  id: string;
  clientId: string;
  refresh: string;
  since: number;
}

export interface SyncedState {
  dna?: Record<string, SongDna>;
  feedback?: Feedback;
  history?: SuggestionHistory;
  dailySeen?: string[];
  auto?: {
    dailyPlaylistId?: string;
    dailyDate?: string;
    monthly?: Record<string, { id: string; url?: string }>;
    core?: Record<string, { id: string; url: string; name: string; updated: string; written: string[] }>;
  };
  updatedAt?: number;
}

const TZ = 'Europe/Berlin';
export const berlinDate = (d = new Date()) => d.toLocaleDateString('sv-SE', { timeZone: TZ });
export const berlinMonthKey = (d = new Date()) => berlinDate(d).slice(0, 7);

async function refreshAccess(user: AutoUser): Promise<string> {
  const res = await fetch('https://accounts.spotify.com/api/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ grant_type: 'refresh_token', refresh_token: user.refresh, client_id: user.clientId }),
  });
  const data = (await res.json().catch(() => ({}))) as { access_token?: string; refresh_token?: string; error?: string };
  if (!res.ok || !data.access_token) throw new Error(`Spotify-Token: ${data.error ?? res.status}`);
  // Spotify rotiert Refresh-Tokens: das neue sofort sichern, sonst ist die Automatik morgen ausgesperrt.
  if (data.refresh_token && data.refresh_token !== user.refresh) {
    user.refresh = data.refresh_token;
    await setJson(keys.user(user.id), user);
  }
  return data.access_token;
}

async function allLikes(): Promise<Track[]> {
  const first = await spotify.likedPage(0);
  const offsets: number[] = [];
  for (let o = 50; o < first.total; o += 50) offsets.push(o);
  const pages: Track[][] = [first.tracks];
  let cursor = 0;
  const worker = async () => {
    while (cursor < offsets.length) {
      const i = cursor++;
      pages[i + 1] = (await spotify.likedPage(offsets[i])).tracks;
    }
  };
  await Promise.all([worker(), worker(), worker(), worker()]);
  const seen = new Set<string>();
  return pages.flat().filter((t) => !seen.has(t.id) && seen.add(t.id));
}

function remember(history: SuggestionHistory, ids: string[], now: number) {
  for (const id of ids) history[id] = [...(history[id] ?? []).filter((t) => now - t < 120 * 86_400_000), now].slice(-6);
}

async function playlistFor(existingId: string | undefined, name: string, description: string, meId: string): Promise<string> {
  const mine = (await spotify.myPlaylists()).filter((p) => p.ownerId === meId);
  if (existingId && mine.some((p) => p.id === existingId)) return existingId;
  const byName = mine.find((p) => p.name === name && p.description?.includes('Vibeify'));
  if (byName) return byName.id;
  return (await spotify.createPlaylist(name, description)).id;
}

export async function runForUser(userId: string, now = new Date()): Promise<string> {
  const user = await getJson<AutoUser>(keys.user(userId));
  if (!user) return 'kein Zugang hinterlegt';
  const access = await refreshAccess(user);
  spotify.setTokenProvider(async () => access);

  const state = (await getJson<SyncedState>(keys.state(userId))) ?? {};
  const auto = { monthly: {}, ...(state.auto ?? {}) } as Required<NonNullable<SyncedState['auto']>>;
  const today = berlinDate(now);
  const month = berlinMonthKey(now);
  const needDaily = auto.dailyDate !== today;
  const needMonthly = !auto.monthly[month];
  const dueCore = Object.entries(auto.core ?? {}).filter(([, c]) => c.updated && coreDue(c.updated, today));
  if (!needDaily && !needMonthly && !dueCore.length) return 'nichts zu tun';

  const me = await spotify.getMe();
  const [library, short, medium, long, recent] = await Promise.all([
    allLikes(),
    spotify.topTracks('short_term'),
    spotify.topTracks('medium_term'),
    spotify.topTracks('long_term'),
    spotify.recentlyPlayed().catch(() => []),
  ]);
  if (library.length < 50) return 'zu wenige Likes';
  const input: EngineInput = {
    library,
    dna: state.dna ?? {},
    signals: {
      topShort: short.map((t) => t.id),
      topMedium: medium.map((t) => t.id),
      topLong: long.map((t) => t.id),
      recent: recent.map((r) => ({ id: r.track.id, playedAt: r.playedAt })),
    },
    feedback: state.feedback ?? { bangers: {}, nope: {} },
    history: state.history ?? {},
    now: now.getTime(),
  };
  const history = { ...input.history };
  const done: string[] = [];

  if (needDaily) {
    const { tracks, seen } = dailySurprise(input, new Set(state.dailySeen ?? []), DAILY_LENGTH);
    if (tracks.length) {
      const id = await playlistFor(auto.dailyPlaylistId, 'Tägliche Überraschung', `${DAILY_LENGTH} fast vergessene Lieblingssongs, jeden Tag neu. · Vibeify`, me.id);
      auto.dailyPlaylistId = id;
      await spotify.replaceItems(id, tracks.map((t) => t.uri));
      await spotify
        .updateDetails(id, { description: `${DAILY_LENGTH} fast vergessene Lieblingssongs, neu am ${now.toLocaleDateString('de-DE', { timeZone: TZ })}. · Vibeify` })
        .catch(() => {});
      auto.dailyDate = today;
      state.dailySeen = [...seen];
      remember(history, tracks.map((t) => t.id), now.getTime());
      done.push(`Tägliche Überraschung (${tracks.length})`);
    }
  }

  if (needMonthly && short.length) {
    const favorites = short.slice(0, 25).map((t) => `${t.name} – ${t.artists[0]?.name ?? ''}`);
    const found = await discover({ topArtists: [], genres: [], favorites }, 'similar', 25, now).catch(() => ({ items: [] as { title: string; artist: string; why: string }[] }));
    const liked = new Set(library.map((t) => t.id));
    const discoveries: PickedTrack[] = [];
    // Echte Trends zuerst: TikTok-Trendlisten und Neuerscheinungen aus öffentlichen Spotify-Playlists.
    const [tiktok, fresh] = await Promise.all([
      scoutTrends('tiktok', { now }).catch(() => []),
      scoutTrends('new', { now }).catch(() => []),
    ]);
    for (const h of [...tiktok.slice(0, 30), ...fresh.slice(0, 20)]) {
      if (discoveries.length >= 25) break;
      if (!liked.has(h.track.id) && !input.feedback.nope[h.track.id] && !discoveries.some((d) => d.track.id === h.track.id))
        discoveries.push({ track: h.track, status: 'forgotten', score: 1, source: 'discovery', reason: h.why });
    }
    for (const s of found.items.slice(0, 40)) {
      const t = await spotify.findTrack(s.title, s.artist).catch(() => null);
      if (t && !liked.has(t.id) && !input.feedback.nope[t.id] && !discoveries.some((d) => d.track.id === t.id))
        discoveries.push({ track: t, status: 'forgotten', score: 1, source: 'discovery', reason: s.why });
    }
    const { intent, tracks } = monthlyMix(input, short, discoveries, MONTHLY_LENGTH);
    if (tracks.length) {
      const id = await playlistFor(undefined, intent.name, `${intent.description} · Vibeify`, me.id);
      auto.monthly[month] = { id, url: `https://open.spotify.com/playlist/${id}` };
      await setJson(keys.state(userId), { ...state, auto, history, updatedAt: Date.now() }); // Id sofort sichern
      await spotify.replaceItems(id, tracks.map((p) => p.track.uri));
      remember(history, tracks.filter((p) => p.source === 'library').map((p) => p.track.id), now.getTime());
      done.push(`${monthName(now)} (${tracks.length})`);
    }
  }

  // Feste Playlists: jede Woche auffrischen. Selbst Hinzugefügtes und Flammen bleiben.
  if (dueCore.length) {
    const playlists = await spotify.myPlaylists();
    for (const [coreId, entry] of dueCore) {
      const def = coreById(coreId);
      if (!def) continue;
      try {
        if (!playlists.some((p) => p.id === entry.id)) {
          delete auto.core[coreId]; // in Spotify gelöscht: nicht neu anlegen
          continue;
        }
        const cand = await coreCandidates(def, { input, meId: me.id, exclude: new Set(Object.values(auto.core).map((c) => c.id)), now, playlists, check: (i) => vibeCheck(i) });
        const current = await spotify.playlistTracks(entry.id);
        const fitting = new Set([...cand.library, ...cand.legacy, ...cand.trends].map(songKey));
        const { tracks, written } = composeCore({
          length: def.length,
          ...cand,
          stillFits: (t) => fitting.has(songKey(t)),
          current,
          written: entry.written,
          bangers: input.feedback.bangers,
          nope: input.feedback.nope,
        });
        if (tracks.length < 10) continue;
        await spotify.replaceItems(entry.id, tracks.map((t) => t.uri));
        auto.core[coreId] = { ...entry, updated: today, written };
        done.push(`${entry.name} aufgefrischt`);
      } catch (e) {
        done.push(`${entry.name}: ${(e as Error).message}`);
      }
    }
  }

  // Frisch lesen und nur Automatik-Felder überschreiben, damit parallele Browser-Updates (z. B. neue DNA) nicht verloren gehen.
  const latest = (await getJson<SyncedState>(keys.state(userId))) ?? {};
  await setJson(keys.state(userId), { ...latest, auto, dailySeen: state.dailySeen, history: { ...latest.history, ...history }, updatedAt: Date.now() });
  return done.join(', ') || 'nichts erstellt';
}

export async function logRun(userId: string, result: string, ok: boolean) {
  await kv('LPUSH', keys.log(userId), JSON.stringify({ at: Date.now(), ok, result }));
  await kv('LTRIM', keys.log(userId), 0, 29);
}
