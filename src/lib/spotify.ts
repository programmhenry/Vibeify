// Spotify Web API, Stand 2026 (Personal Tier): /items statt /tracks, POST /me/playlists,
// /me/library zum Speichern/Entfernen, Suche max. 10 Treffer, keine Sammelabfrage für Künstler.
import { accessToken } from './auth.js'; // .js: wird auch serverseitig (Cron) unter Node geladen
import type { Track } from '../engine/types.js';

const API = 'https://api.spotify.com/v1';

export class SpotifyError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

// Im Browser kommt das Token aus dem PKCE-Login; die Server-Automatik setzt ihr eigenes.
let tokenProvider: () => Promise<string> = accessToken;
export const setTokenProvider = (fn: () => Promise<string>) => {
  tokenProvider = fn;
};

export async function sp<T = any>(path: string, init: RequestInit = {}, attempt = 0): Promise<T> {
  const token = await tokenProvider();
  const res = await fetch(path.startsWith('http') ? path : `${API}${path}`, {
    ...init,
    headers: { Authorization: `Bearer ${token}`, ...(init.body && typeof init.body === 'string' ? { 'Content-Type': 'application/json' } : {}), ...init.headers },
  });
  if (res.status === 429 && attempt < 5) {
    const wait = Number(res.headers.get('Retry-After') || 2) * 1000;
    await sleep(Math.min(wait, 30_000) + attempt * 500);
    return sp(path, init, attempt + 1);
  }
  // 5xx nur bei idempotenten Aufrufen wiederholen: ein doppelter POST legt sonst Playlists/Songs doppelt an.
  if (res.status >= 500 && attempt < 2 && (init.method ?? 'GET') !== 'POST') {
    await sleep(800 * (attempt + 1));
    return sp(path, init, attempt + 1);
  }
  if (!res.ok) {
    const body = await res.json().catch(() => ({}));
    throw new SpotifyError(res.status, body?.error?.message || `Spotify-Fehler ${res.status}`);
  }
  if (res.status === 204) return undefined as T;
  const text = await res.text();
  return (text ? JSON.parse(text) : undefined) as T;
}

export function toTrack(raw: any, addedAt?: string): Track | null {
  if (!raw?.id || raw.type === 'episode' || raw.is_local) return null;
  // Bei Relinking (market=from_token) die gespeicherte Original-Version verwenden, sonst greifen Entfernen/Backups ins Leere.
  return {
    id: raw.linked_from?.id ?? raw.id,
    uri: raw.linked_from?.uri ?? raw.uri,
    name: raw.name,
    artists: (raw.artists ?? []).map((a: any) => ({ id: a.id, name: a.name })),
    album: {
      id: raw.album?.id,
      name: raw.album?.name ?? '',
      image: raw.album?.images?.[raw.album.images.length > 1 ? 1 : 0]?.url ?? raw.album?.images?.[0]?.url,
      imageLarge: raw.album?.images?.[0]?.url,
      releaseDate: raw.album?.release_date,
      type: raw.album?.album_type,
      artist: raw.album?.artists?.[0]?.name,
    },
    addedAt: addedAt ?? new Date(0).toISOString(),
    durationMs: raw.duration_ms ?? 0,
    isPlayable: raw.is_playable,
    explicit: !!raw.explicit,
  };
}

// ---------- Profil ----------

export interface Me {
  id: string;
  name: string;
  image?: string;
}

export async function getMe(): Promise<Me> {
  const me = await sp('/me');
  return { id: me.id, name: me.display_name || me.id, image: me.images?.[0]?.url };
}

// ---------- Likes ----------

export async function likedPage(offset: number, limit = 50) {
  const data = await sp(`/me/tracks?limit=${limit}&offset=${offset}&market=from_token`);
  return {
    total: data.total as number,
    tracks: (data.items as any[]).map((it) => toTrack(it.track, it.added_at)).filter(Boolean) as Track[],
  };
}

export async function saveToLibrary(uris: string[]) {
  for (let i = 0; i < uris.length; i += 40) await sp(`/me/library?uris=${encodeURIComponent(uris.slice(i, i + 40).join(','))}`, { method: 'PUT' });
}

export async function removeFromLibrary(uris: string[]) {
  for (let i = 0; i < uris.length; i += 40) await sp(`/me/library?uris=${encodeURIComponent(uris.slice(i, i + 40).join(','))}`, { method: 'DELETE' });
}

// ---------- Hörverhalten ----------

export async function topTracks(range: 'short_term' | 'medium_term' | 'long_term'): Promise<Track[]> {
  const data = await sp(`/me/top/tracks?limit=50&time_range=${range}`);
  return (data.items as any[]).map((t) => toTrack(t)).filter(Boolean) as Track[];
}

export async function topArtists(range: 'short_term' | 'medium_term' = 'medium_term'): Promise<{ id: string; name: string; genres: string[] }[]> {
  const data = await sp(`/me/top/artists?limit=30&time_range=${range}`);
  return (data.items as any[]).map((a) => ({ id: a.id, name: a.name, genres: a.genres ?? [] }));
}

export interface Release {
  id: string;
  name: string;
  releaseDate: string;
  artist: string;
  image?: string;
  imageLarge?: string;
}

/** Neueste Singles und Alben eines Künstlers (Spotify sortiert nach Typ, deshalb selbst nach Datum sortieren). */
export async function artistReleases(artistId: string): Promise<Release[]> {
  const data = await sp(`/artists/${artistId}/albums?include_groups=single,album&limit=20`);
  return ((data.items ?? []) as any[])
    .filter((a) => a?.release_date_precision === 'day')
    .map((a) => ({
      id: a.id,
      name: a.name,
      releaseDate: a.release_date,
      artist: a.artists?.[0]?.name ?? '',
      image: a.images?.[a.images.length > 1 ? 1 : 0]?.url ?? a.images?.[0]?.url,
      imageLarge: a.images?.[0]?.url,
    }))
    .sort((a, b) => b.releaseDate.localeCompare(a.releaseDate));
}

/** Erste Songs eines Releases als vollwertige Tracks (Album-Infos ergänzt). */
export async function releaseTracks(r: Release, limit = 3): Promise<Track[]> {
  const data = await sp(`/albums/${r.id}/tracks?limit=${limit}`);
  return ((data.items ?? []) as any[])
    .map((raw) => toTrack({ ...raw, album: { id: r.id, name: r.name, release_date: r.releaseDate, images: [r.imageLarge, r.image].filter(Boolean).map((url) => ({ url })) } }))
    .filter((t): t is Track => !!t);
}

export async function recentlyPlayed(): Promise<{ track: Track; playedAt: string; context?: string }[]> {
  const data = await sp('/me/player/recently-played?limit=50');
  return (data.items as any[])
    .map((it) => ({ track: toTrack(it.track)!, playedAt: it.played_at as string, context: (it.context?.uri as string | undefined) ?? undefined }))
    .filter((x) => x.track);
}

// ---------- Suche ----------

const norm = (s: string) => s.toLowerCase().normalize('NFKD').replace(/[^\p{L}\p{N} ]/gu, ' ').replace(/\s+/g, ' ').trim();

/** Findet einen Song über Titel + Künstler (Suche liefert seit 2026 max. 10 Treffer). */
export async function findTrack(title: string, artist: string): Promise<Track | null> {
  const q = `track:${title.replace(/["']/g, '')} artist:${artist.replace(/["']/g, '')}`;
  let data = await sp(`/search?type=track&limit=5&q=${encodeURIComponent(q)}`);
  let items: any[] = data.tracks?.items ?? [];
  if (!items.length) {
    data = await sp(`/search?type=track&limit=5&q=${encodeURIComponent(`${title} ${artist}`)}`);
    items = data.tracks?.items ?? [];
  }
  const nt = norm(title);
  const na = norm(artist);
  const best =
    items.find((t) => norm(t.name).startsWith(nt) && t.artists.some((a: any) => norm(a.name).includes(na) || na.includes(norm(a.name)))) ??
    items.find((t) => t.artists.some((a: any) => norm(a.name) === na));
  return best ? toTrack(best) : null;
}

// ---------- Playlists ----------

export interface PlaylistInfo {
  id: string;
  name: string;
  image?: string;
  total: number;
  ownerId: string;
  description?: string;
}

export async function myPlaylists(): Promise<PlaylistInfo[]> {
  const out: PlaylistInfo[] = [];
  let next: string | null = '/me/playlists?limit=50';
  while (next) {
    const data: any = await sp(next);
    for (const p of data.items ?? []) {
      if (!p) continue;
      out.push({
        id: p.id,
        name: p.name,
        image: p.images?.[0]?.url,
        total: p.items?.total ?? p.tracks?.total ?? 0,
        ownerId: p.owner?.id,
        description: p.description,
      });
    }
    next = data.next;
  }
  return out;
}

export async function playlistTracks(id: string): Promise<Track[]> {
  const out: Track[] = [];
  let next: string | null = `/playlists/${id}/items?limit=100&market=from_token`;
  while (next) {
    const data: any = await sp(next);
    for (const it of data.items ?? []) {
      const t = toTrack(it.item ?? it.track, it.added_at);
      if (t) out.push(t);
    }
    next = data.next;
  }
  return out;
}

export interface PublicPlaylist {
  id: string;
  name: string;
  ownerId: string;
  total: number;
}

/** Öffentliche Playlists über die Suche (Spotifys eigene Redaktions-Listen liefert die API Apps nicht). */
export async function searchPlaylists(q: string, limit = 10): Promise<PublicPlaylist[]> {
  const data = await sp(`/search?type=playlist&limit=${limit}&q=${encodeURIComponent(q)}`);
  return ((data.playlists?.items ?? []) as any[])
    .filter((p) => p?.id)
    .map((p) => ({ id: p.id, name: p.name ?? '', ownerId: p.owner?.id ?? '', total: p.items?.total ?? p.tracks?.total ?? 0 }));
}

/** Erste Seite einer fremden Playlist: Songs mit dem Datum, an dem sie dort hinzugefügt wurden. */
export async function playlistHead(id: string, limit = 100): Promise<{ track: Track; addedAt: string }[]> {
  const data: any = await sp(`/playlists/${id}/items?limit=${limit}`);
  return ((data.items ?? []) as any[])
    .map((it) => ({ track: toTrack(it.item ?? it.track, it.added_at), addedAt: (it.added_at as string) ?? '' }))
    .filter((x): x is { track: Track; addedAt: string } => !!x.track);
}

/** Rohinhalt für Backups: alle URIs plus Anzahl Einträge, die sich nicht wiederherstellen ließen (lokale Dateien, Podcasts). */
export async function playlistSnapshot(id: string): Promise<{ uris: string[]; unsupported: number }> {
  const uris: string[] = [];
  let unsupported = 0;
  let next: string | null = `/playlists/${id}/items?limit=100`;
  while (next) {
    const data: any = await sp(next);
    for (const it of data.items ?? []) {
      const item = it.item ?? it.track;
      if (!item?.uri || item.is_local || item.type !== 'track') unsupported++;
      else uris.push(item.linked_from?.uri ?? item.uri);
    }
    next = data.next;
  }
  return { uris, unsupported };
}

export async function createPlaylist(name: string, description: string): Promise<{ id: string; url: string }> {
  const p = await sp('/me/playlists', { method: 'POST', body: JSON.stringify({ name, description, public: false }) });
  return { id: p.id, url: p.external_urls?.spotify };
}

/** Ersetzt den kompletten Inhalt (erste 100 per PUT, Rest per POST). */
export async function replaceItems(playlistId: string, uris: string[]) {
  if (!uris.length) throw new Error('Leere Liste: Playlist wird nicht geleert.');
  await sp(`/playlists/${playlistId}/items`, { method: 'PUT', body: JSON.stringify({ uris: uris.slice(0, 100) }) });
  for (let i = 100; i < uris.length; i += 100)
    await sp(`/playlists/${playlistId}/items`, { method: 'POST', body: JSON.stringify({ uris: uris.slice(i, i + 100) }) });
}

/** Hängt Songs ans Ende an (in 100er-Blöcken), ohne Bestehendes anzufassen. */
export async function appendItems(playlistId: string, uris: string[]) {
  for (let i = 0; i < uris.length; i += 100)
    await sp(`/playlists/${playlistId}/items`, { method: 'POST', body: JSON.stringify({ uris: uris.slice(i, i + 100) }) });
}

export async function updateDetails(playlistId: string, details: { name?: string; description?: string }) {
  await sp(`/playlists/${playlistId}`, { method: 'PUT', body: JSON.stringify(details) });
}

/** Cover hochladen: JPEG als Base64, max. 256 KB. */
export async function uploadCover(playlistId: string, jpegBase64: string) {
  const token = await accessToken();
  const res = await fetch(`${API}/playlists/${playlistId}/images`, {
    method: 'PUT',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'image/jpeg' },
    body: jpegBase64,
  });
  if (!res.ok) throw new SpotifyError(res.status, 'Cover-Upload fehlgeschlagen');
}

// ---------- Abspielen ----------

/** Hält die Wiedergabe an (Fehler egal, z. B. wenn schon pausiert). */
export async function pause(): Promise<void> {
  await sp('/me/player/pause', { method: 'PUT' }).catch(() => undefined);
}

/** Springt im laufenden Song an eine Stelle. */
export async function seek(positionMs: number): Promise<boolean> {
  try {
    await sp(`/me/player/seek?position_ms=${Math.max(0, Math.round(positionMs))}`, { method: 'PUT' });
    return true;
  } catch {
    return false;
  }
}

/** Spielt auf dem aktiven Spotify-Gerät. Gibt false zurück, wenn keins aktiv ist. */
export async function play(opts: { uris?: string[]; contextUri?: string; positionMs?: number }): Promise<boolean> {
  try {
    await sp('/me/player/play', {
      method: 'PUT',
      body: JSON.stringify({
        ...(opts.contextUri ? { context_uri: opts.contextUri } : { uris: opts.uris?.slice(0, 100) }),
        ...(opts.positionMs ? { position_ms: opts.positionMs } : {}),
      }),
    });
    return true;
  } catch (e) {
    if (e instanceof SpotifyError && (e.status === 404 || e.status === 403)) {
      const devices = await sp('/me/player/devices').catch(() => ({ devices: [] }));
      const device = devices.devices?.[0];
      if (!device) return false;
      await sp(`/me/player/play?device_id=${device.id}`, {
        method: 'PUT',
        body: JSON.stringify(opts.contextUri ? { context_uri: opts.contextUri } : { uris: opts.uris?.slice(0, 100), position_ms: opts.positionMs }),
      });
      return true;
    }
    throw e;
  }
}
