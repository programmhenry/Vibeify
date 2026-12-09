// Sammelt Kandidaten für eine feste Playlist. Läuft im Browser (Anlegen) und in der Server-Automatik.
import * as spotify from './spotify.js';
import { scoutPlaylists } from './trends.js';
import { buildMix } from '../engine/mix.js';
import { fit } from '../engine/score.js';
import { presetById } from '../engine/presets.js';
import type { CoreDef } from '../engine/core.js';
import type { EngineInput, Track } from '../engine/types.js';

/** KI-Vibe-Check (Browser: /api/ai/vibecheck, Server: direkt Gemini). Score 0–10 pro Kandidat. */
export type VibeChecker = (input: { name: string; sample: string[]; rejected: string[]; candidates: { title: string; artist: string }[] }) => Promise<{ scores: Record<number, number> }>;

const label = (t: Track) => `${t.name} – ${t.artists.map((a) => a.name).slice(0, 2).join(', ')}`;

export async function coreCandidates(
  def: CoreDef,
  ctx: { input: EngineInput; meId: string; exclude?: Set<string>; now?: Date; playlists?: spotify.PlaylistInfo[]; check?: VibeChecker },
): Promise<{ library: Track[]; legacy: Track[]; trends: Track[] }> {
  const preset = presetById(def.id);
  if (!preset) throw new Error(`Unbekannte Vorlage: ${def.id}`);
  const intent = { ...preset.intent, length: def.length * 2, discoveryShare: 0 };
  // Nur Likes mit Song-DNA: ohne DNA weiß niemand, ob „What Do You Mean?“ ins Gym gehört.
  // Streng: Der Viral-Bonus darf keinen Pop-Hit ins Gym heben – der Vibe allein muss passen.
  const strict = { ...intent, bangerBias: false };
  const library = buildMix(ctx.input, intent)
    .filter((p) => {
      const dna = ctx.input.dna[p.track.id];
      return dna && fit(dna, strict) >= 0.5;
    })
    .map((p) => p.track);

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
  if (!ctx.check) return { library, legacy: legacy.slice(0, 40), trends: trends.slice(0, 12) };

  // Alte Playlists und Trends streng gegen den Vibe prüfen (in Paketen parallel, wie beim Erweitern).
  const pool = [...legacy.slice(0, 45).map((t) => ({ t, from: 'legacy' as const })), ...trends.slice(0, 45).map((t) => ({ t, from: 'trend' as const }))];
  const name = `${def.name}: ${preset.intent.description}`;
  const sample = library.slice(0, 40).map(label);
  const CHUNK = 30;
  const scores = new Map<number, number>();
  const failed = new Set<number>();
  await Promise.all(
    Array.from({ length: Math.ceil(pool.length / CHUNK) }, async (_, c) => {
      const part = pool.slice(c * CHUNK, (c + 1) * CHUNK);
      try {
        const r = await ctx.check!({ name, sample, rejected: [], candidates: part.map(({ t }) => ({ title: t.name, artist: t.artists[0]?.name ?? '' })) });
        part.forEach((_, i) => scores.set(c * CHUNK + i, r.scores[i] ?? 0));
      } catch {
        part.forEach((_, i) => failed.add(c * CHUNK + i));
      }
    }),
  );
  // Eigene alte Playlists: ab 6/10; fremde Trends: ab 7/10. Ohne Prüfung nur die eigenen alten Songs.
  const passes = (i: number, from: 'legacy' | 'trend') => (failed.has(i) ? from === 'legacy' : (scores.get(i) ?? 0) >= (from === 'legacy' ? 6 : 7));
  return {
    library,
    legacy: pool.filter((p, i) => p.from === 'legacy' && passes(i, 'legacy')).map((p) => p.t),
    trends: pool.filter((p, i) => p.from === 'trend' && passes(i, 'trend')).map((p) => p.t),
  };
}
