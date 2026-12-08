import { vibeCheck, type VibeCandidate } from '../../server/ai.js';
import { HttpError } from '../../server/gemini.js';
import { handler, json, requireUser } from '../../server/http.js';
import { body, str, strList } from '../../server/validate.js';

export const maxDuration = 60;

export const POST = handler(async (request) => {
  await requireUser(request);
  const data = await body(request, 40_000);
  const raw = Array.isArray(data.candidates) ? data.candidates : [];
  if (!raw.length || raw.length > 100) throw new HttpError(400, '1–100 Kandidaten pro Anfrage.');
  const candidates: VibeCandidate[] = raw.map((c: Record<string, unknown>) => ({ title: str(c?.title, 160), artist: str(c?.artist, 160) }));
  const sample = strList(data.sample, 60, 200);
  if (!sample.length) throw new HttpError(400, 'Playlist-Beispiele fehlen.');
  return json(
    await vibeCheck({
      name: str(data.name, 100),
      sample,
      rejected: strList(data.rejected, 40, 200),
      candidates,
    }),
  );
});
