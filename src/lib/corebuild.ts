// Sammelt Kandidaten für eine feste Playlist. Läuft im Browser (Anlegen) und in der Server-Automatik.
import * as spotify from './spotify.js';
import { scoutPlaylists } from './trends.js';
import { buildMix } from '../engine/mix.js';
import { presetById } from '../engine/presets.js';
import type { CoreDef } from '../engine/core.js';
import type { EngineInput, Track } from '../engine/types.js';

export async function coreCandidates(
  def: CoreDef,
  ctx: { input: EngineInput; meId: string; exclude?: Set<string>; now?: Date; playlists?: spotify.PlaylistInfo[] },
): Promise<{ library: Track[]; legacy: Track[]; trends: Track[] }> {
  const preset = presetById(def.id);
  if (!preset) throw new Error(`Unbekannte Vorlage: ${def.id}`);
  const intent = { ...preset.intent, length: def.length * 2, discoveryShare: 0 };
  const library = buildMix(ctx.input, intent).map((p) => p.track);

  // Alte eigene Playlists zum Thema: Songs, die in mehreren davon stehen, zuerst.
  const playlists = ctx.playlists ?? (await spotify.myPlaylists());
  const old = playlists.filter((p) => p.ownerId === ctx.meId && def.match.test(p.name) && !ctx.exclude?.has(p.id) && p.total > 0).slice(0, 5);
  const counts = new Map<string, { track: Track; n: number }>();
  for (const p of old) {
    const tracks = await spotify.playlistTracks(p.id).catch(() => [] as Track[]);
    for (const t of tracks) counts.set(t.id, { track: t, n: (counts.get(t.id)?.n ?? 0) + 1 });
  }
  const legacy = [...counts.values()].sort((a, b) => b.n - a.n).slice(0, 120).map((e) => e.track);

  // Frisch aus öffentlichen Themen-Playlists; Künstler aus deinen Likes leicht bevorzugt.
  const known = new Set(ctx.input.library.flatMap((t) => t.artists.map((a) => a.name.toLowerCase())));
  const hits = await scoutPlaylists(def.queries((ctx.now ?? new Date()).getFullYear()), 'tiktok', { now: ctx.now, maxLists: 10 }).catch(() => []);
  const trends = hits
    .map((h) => ({ t: h.track, s: h.score + (h.track.artists.some((a) => known.has(a.name.toLowerCase())) ? 0.8 : 0) }))
    .sort((a, b) => b.s - a.s)
    .slice(0, 60)
    .map((x) => x.t);
  return { library, legacy, trends };
}
