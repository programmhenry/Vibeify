import { classifyDna, type DnaRequestTrack } from '../../server/ai.js';
import { HttpError } from '../../server/gemini.js';
import { handler, json, requireUser } from '../../server/http.js';
import { body, str } from '../../server/validate.js';

export const maxDuration = 60;

export const POST = handler(async (request) => {
  await requireUser(request);
  const { tracks } = await body(request, 120_000);
  if (!Array.isArray(tracks) || !tracks.length || tracks.length > 150) throw new HttpError(400, '1–150 Songs pro Anfrage.');
  const clean: DnaRequestTrack[] = tracks.map((t: Record<string, unknown>) => ({
    id: str(t?.id, 64),
    title: str(t?.title, 160),
    artist: str(t?.artist, 160),
    year: str(t?.year, 4) || undefined,
  }));
  return json({ dna: await classifyDna(clean) });
});
