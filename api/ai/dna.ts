import { classifyDna, type DnaRequestTrack } from '../../server/ai.js';
import { HttpError } from '../../server/gemini.js';
import { handler, json, requireUser } from '../../server/http.js';

export const maxDuration = 60;

export const POST = handler(async (request) => {
  await requireUser(request);
  const { tracks } = (await request.json()) as { tracks: DnaRequestTrack[] };
  if (!Array.isArray(tracks) || !tracks.length || tracks.length > 150) throw new HttpError(400, '1–150 Songs pro Anfrage.');
  return json({ dna: await classifyDna(tracks) });
});
